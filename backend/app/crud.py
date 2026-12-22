from datetime import date, datetime, timedelta, timezone

from sqlalchemy import delete, exists, func, select, update
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session, selectinload

from app import achievements, models, schemas


def get_settings(db: Session) -> schemas.Settings:
    """Return current settings, falling back to defaults (or None for reminder times) for any missing keys."""
    rows = {r.key: r.value for r in db.scalars(select(models.Setting))}
    return schemas.Settings(
        morning_cutoff_hour=int(rows.get("morning_cutoff_hour", 12)),
        carrots_per_dollar=int(rows.get("carrots_per_dollar", 15)),
        morning_reminder_time=rows.get("morning_reminder_time"),
        evening_reminder_time=rows.get("evening_reminder_time"),
        morning_escalation_minutes=int(rows.get("morning_escalation_minutes", 15)),
        evening_escalation_minutes=int(rows.get("evening_escalation_minutes", 15)),
    )


def update_settings(db: Session, data: schemas.SettingsUpdate) -> schemas.Settings:
    """Apply explicitly provided fields to the settings table (a provided null clears a clearable setting); omitted fields are unchanged."""
    for key, value in data.model_dump(exclude_unset=True).items():
        if value is None:
            db.execute(delete(models.Setting).where(models.Setting.key == key))
            continue
        setting = db.get(models.Setting, key)
        if setting:
            setting.value = str(value)
        else:
            db.add(models.Setting(key=key, value=str(value)))
    db.commit()
    return get_settings(db)


def get_children(db: Session) -> list[models.Child]:
    """Return all child profiles ordered by creation time."""
    return list(db.scalars(select(models.Child).order_by(models.Child.created_at)))


def create_child(db: Session, data: schemas.ChildCreate) -> models.Child:
    """Create and persist a new child profile."""
    child = models.Child(**data.model_dump())
    db.add(child)
    db.commit()
    db.refresh(child)
    return child


def update_child(db: Session, child_id: int, data: schemas.ChildUpdate) -> models.Child | None:
    """Apply partial updates to an existing child profile; returns None if not found."""
    child = db.get(models.Child, child_id)
    if not child:
        return None
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(child, field, value)
    db.commit()
    db.refresh(child)
    return child


def delete_child(db: Session, child_id: int) -> bool:
    """Delete a child profile and all their completions; returns False if not found."""
    child = db.get(models.Child, child_id)
    if not child:
        return False
    db.delete(child)
    db.commit()
    return True


def _ensure_balance(db: Session, child_id: int) -> None:
    """Ensure a zeroed balance exists without committing the caller's transaction."""
    db.execute(
        insert(models.ChildBalance)
        .values(child_id=child_id)
        .on_conflict_do_nothing(index_elements=[models.ChildBalance.child_id])
    )


def get_or_create_balance(db: Session, child_id: int) -> models.ChildBalance | None:
    """Return the persisted balance, creating a zeroed row on first access; None for a missing child."""
    if db.get(models.Child, child_id) is None:
        return None
    try:
        _ensure_balance(db, child_id)
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise
    return db.get(models.ChildBalance, child_id, populate_existing=True)


def get_balance(db: Session, child_id: int) -> schemas.ChildBalance | None:
    """Return the child's carrot balance and its dollar equivalent at the configured conversion rate; None if the child doesn't exist."""
    balance = get_or_create_balance(db, child_id)
    if balance is None:
        return None
    rate = get_settings(db).carrots_per_dollar
    return schemas.ChildBalance(
        child_id=balance.child_id,
        current_balance=balance.current_balance,
        lifetime_earned=balance.lifetime_earned,
        lifetime_redeemed=balance.lifetime_redeemed,
        dollar_value=round(balance.current_balance / rate, 2),
    )


def get_rewards(db: Session, active_only: bool = False) -> list[models.Reward]:
    """Return rewards ordered by carrot cost, optionally only active ones."""
    q = select(models.Reward)
    if active_only:
        q = q.where(models.Reward.is_active == True)  # noqa: E712
    return list(db.scalars(q.order_by(models.Reward.carrot_cost, models.Reward.id)))


def create_reward(db: Session, data: schemas.RewardCreate) -> models.Reward:
    """Create and persist a reward."""
    reward = models.Reward(**data.model_dump())
    db.add(reward)
    db.commit()
    db.refresh(reward)
    return reward


def update_reward(db: Session, reward_id: int, data: schemas.RewardUpdate) -> models.Reward | None:
    """Apply partial updates to a reward; returns None if not found."""
    reward = db.get(models.Reward, reward_id)
    if not reward:
        return None
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(reward, field, value)
    db.commit()
    db.refresh(reward)
    return reward


def delete_reward(db: Session, reward_id: int) -> bool:
    """Delete a reward, detaching it from existing redemption requests so their history is kept; returns False if not found."""
    reward = db.get(models.Reward, reward_id)
    if not reward:
        return False
    db.execute(
        update(models.RedemptionRequest)
        .where(models.RedemptionRequest.reward_id == reward_id)
        .values(reward_id=None)
    )
    db.delete(reward)
    db.commit()
    return True


def create_redemption_request(
    db: Session, child_id: int, reward_id: int
) -> models.RedemptionRequest | str:
    """Create a pending request without deducting carrots; returns an error code ('child_not_found', 'reward_not_found', 'reward_inactive', 'insufficient_balance', 'already_pending') on failure."""
    balance = get_or_create_balance(db, child_id)
    if balance is None:
        return "child_not_found"
    reward = db.get(models.Reward, reward_id)
    if reward is None:
        return "reward_not_found"
    if not reward.is_active:
        return "reward_inactive"
    if reward.carrot_cost > balance.current_balance:
        return "insufficient_balance"
    request = models.RedemptionRequest(
        child_id=child_id, reward_id=reward.id, reward_name=reward.name, carrot_cost=reward.carrot_cost
    )
    db.add(request)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return "already_pending"
    db.refresh(request)
    return request


def get_redemption_requests(
    db: Session, child_id: int | None = None, status: str | None = None
) -> list[models.RedemptionRequest]:
    """Return redemption requests oldest first, optionally filtered by child and status."""
    q = select(models.RedemptionRequest)
    if child_id is not None:
        q = q.where(models.RedemptionRequest.child_id == child_id)
    if status is not None:
        q = q.where(models.RedemptionRequest.status == status)
    return list(db.scalars(q.order_by(models.RedemptionRequest.created_at, models.RedemptionRequest.id)))


def resolve_redemption_request(
    db: Session, request_id: int, approve: bool
) -> models.RedemptionRequest | str:
    """Approve (deducting the snapshotted cost) or deny a pending request; returns an error code ('not_found', 'not_pending', 'insufficient_balance') on failure."""
    request = db.get(models.RedemptionRequest, request_id)
    if request is None:
        return "not_found"
    get_or_create_balance(db, request.child_id)
    claimed = db.execute(
        update(models.RedemptionRequest)
        .where(models.RedemptionRequest.id == request_id, models.RedemptionRequest.status == "pending")
        .values(status="approved" if approve else "denied", resolved_at=datetime.utcnow())
    )
    if claimed.rowcount == 0:
        db.rollback()
        return "not_pending"
    if approve:
        debited = db.execute(
            update(models.ChildBalance)
            .where(
                models.ChildBalance.child_id == request.child_id,
                models.ChildBalance.current_balance >= request.carrot_cost,
            )
            .values(
                current_balance=models.ChildBalance.current_balance - request.carrot_cost,
                lifetime_redeemed=models.ChildBalance.lifetime_redeemed + request.carrot_cost,
            )
        )
        if debited.rowcount == 0:
            db.rollback()
            return "insufficient_balance"
    db.commit()
    db.refresh(request)
    return request


def _goal_with_progress(db: Session, goal: models.Goal, rate: int) -> schemas.Goal:
    """Compute a goal's dollars earned and progress percent from routine and bonus carrots awarded since created_at, capped at 100%."""
    since = goal.created_at.date()
    earned_carrots = db.scalar(
        select(func.coalesce(func.sum(models.TaskCompletion.awarded_carrots), 0)).where(
            models.TaskCompletion.child_id == goal.child_id,
            models.TaskCompletion.completion_date >= since,
        )
    ) + db.scalar(
        select(func.coalesce(func.sum(models.BonusChoreCompletion.awarded_carrots), 0))
        .join(models.BonusChore)
        .where(models.BonusChoreCompletion.child_id == goal.child_id, models.BonusChore.chore_date >= since)
    )
    earned_dollars = round(earned_carrots / rate, 2)
    progress_percent = min(round(earned_dollars / goal.target_dollars * 100, 1), 100.0)
    return schemas.Goal(
        id=goal.id,
        child_id=goal.child_id,
        name=goal.name,
        target_dollars=goal.target_dollars,
        earned_dollars=earned_dollars,
        progress_percent=progress_percent,
        created_at=goal.created_at,
        completed_at=goal.completed_at,
    )


def get_goals(db: Session, child_id: int) -> list[schemas.Goal]:
    """Return a child's goals, active first then completed, each with progress since its creation date."""
    rows = list(
        db.scalars(
            select(models.Goal)
            .where(models.Goal.child_id == child_id)
            .order_by(models.Goal.completed_at.is_not(None), models.Goal.created_at)
        )
    )
    rate = get_settings(db).carrots_per_dollar
    return [_goal_with_progress(db, g, rate) for g in rows]


def create_goal(db: Session, data: schemas.GoalCreate) -> schemas.Goal | None:
    """Create and persist a savings goal; returns None if the child doesn't exist."""
    if db.get(models.Child, data.child_id) is None:
        return None
    goal = models.Goal(child_id=data.child_id, name=data.name, target_dollars=data.target_dollars)
    db.add(goal)
    db.commit()
    db.refresh(goal)
    rate = get_settings(db).carrots_per_dollar
    return _goal_with_progress(db, goal, rate)


def update_goal(db: Session, goal_id: int, data: schemas.GoalUpdate) -> schemas.Goal | None:
    """Apply a partial update (name and/or target) to a goal; returns None if not found."""
    goal = db.get(models.Goal, goal_id)
    if not goal:
        return None
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(goal, field, value)
    db.commit()
    db.refresh(goal)
    rate = get_settings(db).carrots_per_dollar
    return _goal_with_progress(db, goal, rate)


def delete_goal(db: Session, goal_id: int) -> bool:
    """Delete a goal; returns False if not found."""
    goal = db.get(models.Goal, goal_id)
    if not goal:
        return False
    db.delete(goal)
    db.commit()
    return True


def complete_goal(db: Session, goal_id: int) -> schemas.Goal | None:
    """Complete a goal, preserving its original completion time; returns None if not found."""
    goal = db.get(models.Goal, goal_id)
    if not goal:
        return None
    if goal.completed_at is None:
        goal.completed_at = datetime.utcnow()
    db.commit()
    db.refresh(goal)
    rate = get_settings(db).carrots_per_dollar
    return _goal_with_progress(db, goal, rate)


def upsert_push_subscription(db: Session, data: schemas.PushSubscriptionCreate) -> schemas.PushSubscription:
    """Insert a push subscription, or update its keys and child if the endpoint is already stored."""
    statement = insert(models.PushSubscription).values(
        endpoint=data.endpoint, p256dh=data.keys.p256dh,
        auth=data.keys.auth, child_id=data.child_id,
    )
    upsert = statement.on_conflict_do_update(
        index_elements=[models.PushSubscription.endpoint],
        set_={key: getattr(statement.excluded, key) for key in ("p256dh", "auth", "child_id")},
    ).returning(
        models.PushSubscription.id, models.PushSubscription.endpoint,
        models.PushSubscription.child_id, models.PushSubscription.created_at,
    )
    snapshot = schemas.PushSubscription.model_validate(db.execute(upsert).mappings().one())
    db.commit()
    return snapshot


def delete_push_subscription(db: Session, endpoint: str) -> bool:
    """Delete a push subscription by endpoint; returns False if not found."""
    existing = db.scalar(
        select(models.PushSubscription).where(models.PushSubscription.endpoint == endpoint)
    )
    if not existing:
        return False
    db.delete(existing)
    db.commit()
    return True


def get_push_subscriptions(db: Session) -> list[models.PushSubscription]:
    """Return all stored push subscriptions."""
    return list(db.scalars(select(models.PushSubscription)))


def get_achievements(db: Session, child_id: int) -> list[schemas.AchievementStatus]:
    """Return every achievement definition ordered by id, each paired with the child's unlock state for it."""
    unlocks = dict(
        db.execute(
            select(models.ChildAchievement.achievement_id, models.ChildAchievement.unlocked_at)
            .where(models.ChildAchievement.child_id == child_id)
        ).all()
    )
    unlocks = {
        achievement_id: (
            unlocked_at.replace(tzinfo=timezone.utc)
            if unlocked_at.tzinfo is None
            else unlocked_at.astimezone(timezone.utc)
        )
        for achievement_id, unlocked_at in unlocks.items()
        if unlocked_at is not None
    }
    definitions = db.scalars(select(models.Achievement).order_by(models.Achievement.id))
    return [
        schemas.AchievementStatus(
            id=achievement.id,
            name=achievement.name,
            description=achievement.description,
            icon=achievement.icon,
            unlocked=achievement.id in unlocks,
            unlocked_at=unlocks.get(achievement.id),
        )
        for achievement in definitions
    ]


def get_tasks(
    db: Session,
    routine: str | None = None,
    active_only: bool = True,
    child_id: int | None = None,
) -> list[models.Task]:
    """Return tasks, optionally filtered to those visible to a given child (global + assigned)."""
    q = select(models.Task).options(selectinload(models.Task.assignments))
    if routine:
        q = q.where(models.Task.routine == routine)
    if active_only:
        q = q.where(models.Task.is_active == True)  # noqa: E712
    if child_id is not None:
        has_any = exists().where(models.TaskChildAssignment.task_id == models.Task.id)
        assigned_to_child = exists().where(
            models.TaskChildAssignment.task_id == models.Task.id,
            models.TaskChildAssignment.child_id == child_id,
        )
        q = q.where(~has_any | assigned_to_child)
    q = q.order_by(models.Task.sort_order, models.Task.id)
    return list(db.scalars(q))


def create_task(db: Session, data: schemas.TaskCreate) -> models.Task:
    task = models.Task(**data.model_dump())
    db.add(task)
    db.commit()
    db.refresh(task)
    return task


def update_task(db: Session, task_id: int, data: schemas.TaskUpdate) -> models.Task | None:
    task = db.get(models.Task, task_id)
    if not task:
        return None
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(task, field, value)
    db.commit()
    db.refresh(task)
    return task


def delete_task(db: Session, task_id: int) -> bool:
    task = db.get(models.Task, task_id)
    if not task:
        return False
    db.delete(task)
    db.commit()
    return True


def reorder_task(db: Session, task_id: int, data: schemas.TaskReorder) -> bool:
    """Move a task among all routine siblings and persist their positions atomically."""
    task = db.get(models.Task, task_id)
    if not task:
        return False
    siblings = get_tasks(db, routine=task.routine, active_only=False)
    index = siblings.index(task)
    target = index + data.direction
    if not 0 <= target < len(siblings):
        return True
    siblings[index], siblings[target] = siblings[target], siblings[index]
    try:
        for position, sibling in enumerate(siblings):
            sibling.sort_order = position
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise
    return True


def set_task_assignments(
    db: Session, task_id: int, child_ids: list[int]
) -> models.Task | None:
    """Replace all child assignments for the task; empty list makes it visible to all children."""
    task = db.get(models.Task, task_id)
    if not task:
        return None
    child_ids = list(dict.fromkeys(child_ids))
    db.execute(
        delete(models.TaskChildAssignment).where(
            models.TaskChildAssignment.task_id == task_id
        )
    )
    for child_id in child_ids:
        db.add(models.TaskChildAssignment(task_id=task_id, child_id=child_id))
    db.commit()
    return db.scalar(
        select(models.Task)
        .options(selectinload(models.Task.assignments))
        .where(models.Task.id == task_id)
    )


def get_completions(
    db: Session,
    completion_date: date,
    routine: str | None = None,
    child_id: int | None = None,
) -> list[models.TaskCompletion]:
    """Return completions of active tasks for the date, optionally filtered by nonempty routine; child_id=None selects only completions with no child."""
    q = (
        select(models.TaskCompletion)
        .join(models.Task)
        .where(models.TaskCompletion.completion_date == completion_date)
        .where(models.Task.is_active == True)  # noqa: E712
    )
    if routine:
        q = q.where(models.Task.routine == routine)
    if child_id is not None:
        q = q.where(models.TaskCompletion.child_id == child_id)
    else:
        q = q.where(models.TaskCompletion.child_id.is_(None))
    return list(db.scalars(q))


def has_completions_for_routine(db: Session, routine: str, completion_date: date) -> bool:
    """Return whether any completion of a routine task (including archived tasks) exists for completion_date, across all children."""
    q = (
        select(models.TaskCompletion.id)
        .join(models.Task)
        .where(models.TaskCompletion.completion_date == completion_date)
        .where(models.Task.routine == routine)
        .limit(1)
    )
    return db.scalar(q) is not None


def task_exists(db: Session, task_id: int) -> bool:
    """Return whether a task with the given id exists."""
    return db.get(models.Task, task_id) is not None


def _credit_balance(db: Session, child_id: int | None, carrot_value: int) -> None:
    """Add carrot_value to the child's lifetime_earned and current_balance; no-op without a child."""
    if child_id is None:
        return
    _ensure_balance(db, child_id)
    db.execute(
        update(models.ChildBalance)
        .where(models.ChildBalance.child_id == child_id)
        .values(
            lifetime_earned=models.ChildBalance.lifetime_earned + carrot_value,
            current_balance=models.ChildBalance.current_balance + carrot_value,
        )
    )


def _debit_balance(db: Session, child_id: int | None, carrot_value: int) -> None:
    """Subtract carrots with a zero floor in the caller's transaction; no-op without a child."""
    if child_id is None:
        return
    _ensure_balance(db, child_id)
    db.execute(
        update(models.ChildBalance)
        .where(models.ChildBalance.child_id == child_id)
        .values(current_balance=func.max(models.ChildBalance.current_balance - carrot_value, 0))
    )


def toggle_completion(
    db: Session, task_id: int, completion_date: date, child_id: int | None = None
) -> schemas.ToggleResult | str | None:
    """Persist a toggle for the task/date and child (None selects no child), crediting or debiting that child's carrot balance; return deleted with no completion or created with the new or concurrently inserted completion, None for a missing task or child, or 'not_scheduled' when completing a task on a weekday it isn't scheduled (undo is always allowed); a child's completion of a task needing a parent check is created pending with no carrots; propagate IntegrityError when insertion fails with no matching completion and no missing task/child, and other database errors."""
    task = db.get(models.Task, task_id)
    if task is None:
        return None
    if child_id is not None and db.get(models.Child, child_id) is None:
        return None

    existing = db.scalar(
        select(models.TaskCompletion).where(
            models.TaskCompletion.task_id == task_id,
            models.TaskCompletion.completion_date == completion_date,
            models.TaskCompletion.child_id == child_id,
        )
    )
    if existing:
        awarded_carrots = existing.awarded_carrots
        try:
            deleted = db.execute(
                delete(models.TaskCompletion).where(models.TaskCompletion.id == existing.id)
            )
            newly_unlocked = []
            if deleted.rowcount:
                _debit_balance(db, child_id, awarded_carrots)
                if child_id is not None:
                    newly_unlocked = achievements.evaluate_achievements(db, child_id)
            db.commit()
        except Exception:
            db.rollback()
            raise
        return schemas.ToggleResult(action="deleted", completion=None, newly_unlocked=newly_unlocked)

    if not task.is_scheduled_on(completion_date):
        return "not_scheduled"
    needs_check = task.requires_approval and child_id is not None
    completion = models.TaskCompletion(
        task_id=task_id,
        completion_date=completion_date,
        child_id=child_id,
        awarded_carrots=0 if needs_check else task.carrot_value,
        status="pending" if needs_check else "approved",
    )
    db.add(completion)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        if child_id is not None and db.get(models.Child, child_id) is None:
            return None
        existing = db.scalar(
            select(models.TaskCompletion).where(
                models.TaskCompletion.task_id == task_id,
                models.TaskCompletion.completion_date == completion_date,
                models.TaskCompletion.child_id == child_id,
            )
        )
        if existing is None:
            raise
        return schemas.ToggleResult(
            action="created",
            completion=schemas.Completion.model_validate(existing),
        )
    except SQLAlchemyError:
        db.rollback()
        raise
    try:
        _credit_balance(db, child_id, completion.awarded_carrots)
        newly_unlocked = achievements.evaluate_achievements(db, child_id) if child_id is not None and not needs_check else []
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(completion)
    return schemas.ToggleResult(
        action="created",
        completion=schemas.Completion.model_validate(completion),
        newly_unlocked=newly_unlocked,
    )


def get_range_summary(db: Session, start_date: date, end_date: date, child_id: int | None = None) -> schemas.RangeSummary:
    """Return daily carrot totals for the inclusive range, in date order.

    Both routines use currently active tasks and their current carrot values
    and schedules, including for past dates; a task only counts on its
    scheduled weekdays. Days with no completions earn zero. A reversed
    range returns an empty days list. Optionally scoped to a single child;
    otherwise each task's total scales by the number of children it is
    visible to, plus one slot on dates that have an unassigned completion
    (at least one slot per day), matching get_daily_summary. Database errors
    propagate.
    """
    all_tasks = get_tasks(db, active_only=True, child_id=child_id)
    tasks_by_id = {t.id: t for t in all_tasks}
    num_children = len(get_children(db)) if child_id is None else 0
    base_totals = [
        sum(
            t.carrot_value * ((len(t.assignments) or max(num_children, 1)) if child_id is None else 1)
            for t in all_tasks if t.schedule_mask & (1 << weekday)
        )
        for weekday in range(7)
    ]
    unassigned_totals = [
        sum(t.carrot_value for t in all_tasks if t.schedule_mask & (1 << weekday)) if num_children else 0
        for weekday in range(7)
    ]

    q = (
        select(models.TaskCompletion)
        .join(models.Task)
        .where(models.TaskCompletion.completion_date >= start_date)
        .where(models.TaskCompletion.completion_date <= end_date)
        .where(models.Task.is_active == True)  # noqa: E712
        .where(models.TaskCompletion.status == "approved")
    )
    if child_id is not None:
        q = q.where(models.TaskCompletion.child_id == child_id)
    completions = list(db.scalars(q))

    earned_by_date: dict[date, int] = {}
    earned_by_routine: dict[tuple[date, str], int] = {}
    count_by_task: dict[int, int] = {}
    unassigned_dates: set[date] = set()
    for c in completions:
        task = tasks_by_id.get(c.task_id)
        if task and task.is_scheduled_on(c.completion_date):
            earned_by_date[c.completion_date] = (
                earned_by_date.get(c.completion_date, 0) + task.carrot_value
            )
            key = (c.completion_date, task.routine)
            earned_by_routine[key] = earned_by_routine.get(key, 0) + task.carrot_value
            count_by_task[c.task_id] = count_by_task.get(c.task_id, 0) + 1
            if child_id is None and c.child_id is None:
                unassigned_dates.add(c.completion_date)

    days: list[schemas.DayCarrots] = []
    current = start_date
    while current <= end_date:
        day_total = base_totals[current.weekday()]
        if child_id is None:
            day_total += unassigned_totals[current.weekday()] * int(current in unassigned_dates)
        days.append(schemas.DayCarrots(
            date=current,
            earned_carrots=earned_by_date.get(current, 0),
            total_carrots=day_total,
            morning_earned_carrots=earned_by_routine.get((current, "morning"), 0),
            evening_earned_carrots=earned_by_routine.get((current, "evening"), 0),
        ))
        if current == end_date:
            break
        current += timedelta(days=1)

    task_stats = [
        schemas.TaskStat(
            task_id=t.id,
            name=t.name,
            routine=t.routine,
            count=count_by_task.get(t.id, 0),
        )
        for t in all_tasks
    ]

    return schemas.RangeSummary(
        start_date=start_date,
        end_date=end_date,
        days=days,
        task_stats=task_stats,
    )


def get_streaks(
    db: Session, routine: str | None = None, child_id: int | None = None
) -> schemas.StreakSummary:
    """Return current and longest consecutive-day completion streaks.

    A day counts if at least one active task was completed on one of its
    scheduled weekdays. A day with nothing scheduled neither counts nor
    breaks a streak. Optionally scoped to a single routine; omitting routine
    spans both. Optionally scoped to a single child (only tasks visible to
    them); omitting child_id counts a day for any child's completion. The
    current streak counts backward from today; a missed scheduled day breaks it.
    """
    today = date.today()
    masks = {t.id: t.schedule_mask for t in get_tasks(db, routine=routine, active_only=True, child_id=child_id)}
    scheduled_weekdays = {weekday for weekday in range(7) if any(m & (1 << weekday) for m in masks.values())}
    q = (
        select(models.TaskCompletion.completion_date, models.TaskCompletion.task_id)
        .where(models.TaskCompletion.task_id.in_(masks))
        .where(models.TaskCompletion.completion_date <= today)
        .where(models.TaskCompletion.status == "approved")
    )
    if child_id is not None:
        q = q.where(models.TaskCompletion.child_id == child_id)
    completed = {d for d, task_id in db.execute(q) if masks[task_id] & (1 << d.weekday())}

    if not completed:
        return schemas.StreakSummary(current_streak=0, longest_streak=0, last_completion_date=None)

    earliest = min(completed)
    current = 0
    cursor = today
    while cursor >= earliest:
        if cursor in completed:
            current += 1
        elif cursor.weekday() in scheduled_weekdays:
            break
        cursor -= timedelta(days=1)

    return schemas.StreakSummary(
        current_streak=current,
        longest_streak=achievements.longest_run(sorted(completed), scheduled_weekdays),
        last_completion_date=max(completed),
    )


def get_daily_summary(
    db: Session, summary_date: date, child_id: int | None = None
) -> schemas.DailySummary:
    """Return assignment-aware carrot totals for tasks scheduled on the date's weekday, including an extra capacity slot for unassigned completions."""
    all_tasks = [t for t in get_tasks(db, active_only=True, child_id=child_id) if t.is_scheduled_on(summary_date)]
    q = (
        select(models.TaskCompletion)
        .join(models.Task)
        .where(models.TaskCompletion.completion_date == summary_date)
        .where(models.Task.is_active == True)  # noqa: E712
        .where(models.TaskCompletion.status == "approved")
    )
    if child_id is not None:
        q = q.where(models.TaskCompletion.child_id == child_id)
    completions = list(db.scalars(q))
    num_children = len(get_children(db)) if child_id is None else 0
    has_unassigned = any(c.child_id is None for c in completions)
    task_capacities = {
        t.id: max((len(t.assignments) or num_children) + int(has_unassigned), 1)
        if child_id is None else 1
        for t in all_tasks
    }

    def routine_summary(routine: str) -> schemas.RoutineSummary:
        """Return routine totals using each task's capacity and each completion's value."""
        task_values = {t.id: t.carrot_value for t in all_tasks if t.routine == routine}
        completed_ids = [c.task_id for c in completions if c.task_id in task_values]
        total_carrots = sum(value * task_capacities[task_id] for task_id, value in task_values.items())
        earned_carrots = sum(task_values[task_id] for task_id in completed_ids)
        return schemas.RoutineSummary(
            total_carrots=total_carrots,
            earned_carrots=earned_carrots,
            total_count=sum(task_capacities[task_id] for task_id in task_values),
            completed_count=len(completed_ids),
        )

    morning = routine_summary("morning")
    evening = routine_summary("evening")
    return schemas.DailySummary(
        date=summary_date,
        morning=morning,
        evening=evening,
        total_carrots=morning.total_carrots + evening.total_carrots,
        earned_carrots=morning.earned_carrots + evening.earned_carrots,
    )


def _load_bonus_chore(db: Session, chore_id: int) -> models.BonusChore | None:
    """Return a bonus chore with freshly loaded completions, or None."""
    return db.scalar(
        select(models.BonusChore)
        .options(selectinload(models.BonusChore.completions))
        .where(models.BonusChore.id == chore_id)
        .execution_options(populate_existing=True)
    )


def get_bonus_chores(
    db: Session, chore_date: date | None = None, child_id: int | None = None
) -> list[models.BonusChore]:
    """Return bonus chores newest date first, optionally for one date and/or those open to one child (their own plus every-child chores)."""
    q = select(models.BonusChore).options(selectinload(models.BonusChore.completions))
    if chore_date is not None:
        q = q.where(models.BonusChore.chore_date == chore_date)
    if child_id is not None:
        q = q.where((models.BonusChore.child_id == child_id) | models.BonusChore.child_id.is_(None))
    return list(db.scalars(q.order_by(models.BonusChore.chore_date.desc(), models.BonusChore.id)))


def create_bonus_chore(db: Session, data: schemas.BonusChoreCreate) -> models.BonusChore | None:
    """Create a bonus chore; returns None if the named child doesn't exist."""
    if data.child_id is not None and db.get(models.Child, data.child_id) is None:
        return None
    chore = models.BonusChore(**data.model_dump())
    db.add(chore)
    db.commit()
    return _load_bonus_chore(db, chore.id)


def update_bonus_chore(
    db: Session, chore_id: int, data: schemas.BonusChoreUpdate
) -> models.BonusChore | str:
    """Apply a partial update; returns 'not_found' or 'child_not_found' on failure. Carrots already credited are unchanged."""
    chore = db.get(models.BonusChore, chore_id)
    if chore is None:
        return "not_found"
    fields = data.model_dump(exclude_unset=True)
    if fields.get("child_id") is not None and db.get(models.Child, fields["child_id"]) is None:
        return "child_not_found"
    for field, value in fields.items():
        setattr(chore, field, value)
    db.commit()
    return _load_bonus_chore(db, chore_id)


def delete_bonus_chore(db: Session, chore_id: int) -> str | None:
    """Delete a bonus chore nobody has completed; returns 'not_found' or 'has_completions' on failure so credited history is kept."""
    chore = _load_bonus_chore(db, chore_id)
    if chore is None:
        return "not_found"
    if chore.completions:
        return "has_completions"
    db.delete(chore)
    db.commit()
    return None


def toggle_bonus_chore(
    db: Session, chore_id: int, child_id: int
) -> schemas.BonusChoreToggleResult | str:
    """Complete or undo a bonus chore for a child, crediting or debiting the stored award; returns 'not_found', 'child_not_found' or 'not_for_child' on failure."""
    chore = db.get(models.BonusChore, chore_id)
    if chore is None:
        return "not_found"
    if db.get(models.Child, child_id) is None:
        return "child_not_found"
    if chore.child_id not in (None, child_id):
        return "not_for_child"

    existing = db.scalar(
        select(models.BonusChoreCompletion).where(
            models.BonusChoreCompletion.bonus_chore_id == chore_id,
            models.BonusChoreCompletion.child_id == child_id,
        )
    )
    try:
        if existing:
            db.delete(existing)
            _debit_balance(db, child_id, existing.awarded_carrots)
            action = "deleted"
        else:
            db.add(models.BonusChoreCompletion(bonus_chore_id=chore_id, child_id=child_id, awarded_carrots=chore.carrot_value))
            db.flush()
            _credit_balance(db, child_id, chore.carrot_value)
            action = "created"
        newly_unlocked = achievements.evaluate_achievements(db, child_id)
        db.commit()
    except IntegrityError:
        db.rollback()
        return schemas.BonusChoreToggleResult(action="created")
    except Exception:
        db.rollback()
        raise
    return schemas.BonusChoreToggleResult(action=action, newly_unlocked=newly_unlocked)


def get_pending_completions(db: Session) -> list[schemas.PendingCompletion]:
    """Return completions awaiting a parent check, oldest first, with their task's name, routine and current carrot value."""
    rows = db.execute(
        select(models.TaskCompletion, models.Task)
        .join(models.Task)
        .where(models.TaskCompletion.status == "pending")
        .order_by(models.TaskCompletion.completed_at, models.TaskCompletion.id)
    ).all()
    return [
        schemas.PendingCompletion(
            id=completion.id,
            task_id=task.id,
            task_name=task.name,
            routine=task.routine,
            carrot_value=task.carrot_value,
            child_id=completion.child_id,
            completion_date=completion.completion_date,
            completed_at=completion.completed_at,
        )
        for completion, task in rows
    ]


def approve_completion(db: Session, completion_id: int) -> schemas.ApprovalResult | str:
    """Approve a pending completion, crediting the task's current carrot value and evaluating achievements; returns 'not_found' or 'not_pending' on failure."""
    completion = db.get(models.TaskCompletion, completion_id)
    if completion is None:
        return "not_found"
    carrots = completion.task.carrot_value
    try:
        claimed = db.execute(
            update(models.TaskCompletion)
            .where(models.TaskCompletion.id == completion_id, models.TaskCompletion.status == "pending")
            .values(status="approved", awarded_carrots=carrots)
        )
        if claimed.rowcount == 0:
            db.rollback()
            return "not_pending"
        _credit_balance(db, completion.child_id, carrots)
        newly_unlocked = achievements.evaluate_achievements(db, completion.child_id)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(completion)
    return schemas.ApprovalResult(completion=schemas.Completion.model_validate(completion), newly_unlocked=newly_unlocked)


def reject_completion(db: Session, completion_id: int) -> str | None:
    """Delete a pending completion so the task is not done again; returns 'not_found' or 'not_pending' on failure."""
    if db.get(models.TaskCompletion, completion_id) is None:
        return "not_found"
    deleted = db.execute(
        delete(models.TaskCompletion).where(
            models.TaskCompletion.id == completion_id, models.TaskCompletion.status == "pending"
        )
    )
    if deleted.rowcount == 0:
        db.rollback()
        return "not_pending"
    db.commit()
    return None


def create_carrot_adjustment(
    db: Session, child_id: int, data: schemas.CarrotAdjustmentCreate
) -> models.CarrotAdjustment | str:
    """Record an adjustment and apply it to the balance; positive amounts count as earned (and toward carrot achievements), negative ones may not take the balance below zero. Returns 'child_not_found' or 'insufficient_balance' on failure."""
    if db.get(models.Child, child_id) is None:
        return "child_not_found"
    adjustment = models.CarrotAdjustment(child_id=child_id, amount=data.amount, reason=data.reason.strip())
    try:
        if data.amount > 0:
            _credit_balance(db, child_id, data.amount)
        else:
            _ensure_balance(db, child_id)
            debited = db.execute(
                update(models.ChildBalance)
                .where(models.ChildBalance.child_id == child_id, models.ChildBalance.current_balance >= -data.amount)
                .values(current_balance=models.ChildBalance.current_balance + data.amount)
            )
            if debited.rowcount == 0:
                db.rollback()
                return "insufficient_balance"
        db.add(adjustment)
        if data.amount > 0:
            achievements.evaluate_achievements(db, child_id)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(adjustment)
    return adjustment


def get_carrot_adjustments(db: Session, child_id: int, limit: int) -> list[models.CarrotAdjustment] | None:
    """Return a child's most recent adjustments, newest first; None if the child doesn't exist."""
    if db.get(models.Child, child_id) is None:
        return None
    return list(db.scalars(
        select(models.CarrotAdjustment)
        .where(models.CarrotAdjustment.child_id == child_id)
        .order_by(models.CarrotAdjustment.created_at.desc(), models.CarrotAdjustment.id.desc())
        .limit(limit)
    ))


def _payout_schema(payout: models.AllowancePayout) -> schemas.Payout:
    """Convert a stored payout to its API shape with dollars from cents."""
    return schemas.Payout(
        id=payout.id,
        child_id=payout.child_id,
        carrots=payout.carrots,
        dollars=payout.cents / 100,
        payout_date=payout.payout_date,
        note=payout.note,
        created_at=payout.created_at,
    )


def create_payout(db: Session, child_id: int, data: schemas.PayoutCreate) -> schemas.Payout | str:
    """Cash out carrots at the current rate (rounded half-up to the cent), deducting them from the balance as redeemed; returns 'child_not_found' or 'insufficient_balance' on failure. Record-keeping only."""
    if db.get(models.Child, child_id) is None:
        return "child_not_found"
    rate = get_settings(db).carrots_per_dollar
    cents = (data.carrots * 200 + rate) // (2 * rate)
    note = data.note.strip() if data.note and data.note.strip() else None
    payout = models.AllowancePayout(
        child_id=child_id, carrots=data.carrots, cents=cents, payout_date=data.payout_date, note=note
    )
    try:
        _ensure_balance(db, child_id)
        debited = db.execute(
            update(models.ChildBalance)
            .where(models.ChildBalance.child_id == child_id, models.ChildBalance.current_balance >= data.carrots)
            .values(
                current_balance=models.ChildBalance.current_balance - data.carrots,
                lifetime_redeemed=models.ChildBalance.lifetime_redeemed + data.carrots,
            )
        )
        if debited.rowcount == 0:
            db.rollback()
            return "insufficient_balance"
        db.add(payout)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(payout)
    return _payout_schema(payout)


def get_payout_history(db: Session, child_id: int, limit: int) -> schemas.PayoutHistory | None:
    """Return a child's most recent payouts and lifetime totals; None if the child doesn't exist."""
    if db.get(models.Child, child_id) is None:
        return None
    carrots, cents = db.execute(
        select(func.coalesce(func.sum(models.AllowancePayout.carrots), 0), func.coalesce(func.sum(models.AllowancePayout.cents), 0))
        .where(models.AllowancePayout.child_id == child_id)
    ).one()
    payouts = db.scalars(
        select(models.AllowancePayout)
        .where(models.AllowancePayout.child_id == child_id)
        .order_by(models.AllowancePayout.payout_date.desc(), models.AllowancePayout.id.desc())
        .limit(limit)
    )
    return schemas.PayoutHistory(
        lifetime_carrots=carrots, lifetime_dollars=cents / 100, payouts=[_payout_schema(p) for p in payouts]
    )
