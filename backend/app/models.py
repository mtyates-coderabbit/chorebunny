from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base

ALL_DAYS_MASK = 0b1111111


class Setting(Base):
    """A single application-wide key/value setting."""

    __tablename__ = "settings"

    key: Mapped[str] = mapped_column(Text, primary_key=True)
    value: Mapped[str] = mapped_column(Text, nullable=False)


class TaskChildAssignment(Base):
    """Associates a task with a specific child; absence of rows means the task is visible to all children."""

    __tablename__ = "task_child_assignments"

    task_id: Mapped[int] = mapped_column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), primary_key=True)
    child_id: Mapped[int] = mapped_column(Integer, ForeignKey("children.id", ondelete="CASCADE"), primary_key=True)

    task: Mapped["Task"] = relationship("Task", back_populates="assignments")
    child: Mapped["Child"] = relationship("Child", back_populates="assignments")


class Child(Base):
    """A child profile within the household."""

    __tablename__ = "children"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    avatar: Mapped[str] = mapped_column(String, nullable=False, default="🐰")
    color: Mapped[str] = mapped_column(String, nullable=False, default="#F97316")
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)

    completions: Mapped[list["TaskCompletion"]] = relationship(
        "TaskCompletion", back_populates="child", cascade="all, delete-orphan"
    )
    assignments: Mapped[list["TaskChildAssignment"]] = relationship(
        "TaskChildAssignment", back_populates="child", cascade="all, delete-orphan"
    )
    balance: Mapped["ChildBalance | None"] = relationship(
        "ChildBalance", back_populates="child", cascade="all, delete-orphan", uselist=False
    )


class ChildBalance(Base):
    """A child's running carrot balance; one row per child, created lazily on first access."""

    __tablename__ = "child_balances"

    child_id: Mapped[int] = mapped_column(Integer, ForeignKey("children.id", ondelete="CASCADE"), primary_key=True)
    lifetime_earned: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    lifetime_redeemed: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    current_balance: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    child: Mapped["Child"] = relationship("Child", back_populates="balance")


class Achievement(Base):
    """A stable badge definition and the threshold used to unlock it."""

    __tablename__ = "achievements"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    key: Mapped[str] = mapped_column(String, nullable=False, unique=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    description: Mapped[str] = mapped_column(String, nullable=False)
    icon: Mapped[str] = mapped_column(String, nullable=False)
    criteria_type: Mapped[str] = mapped_column(String, nullable=False)
    threshold: Mapped[int] = mapped_column(Integer, nullable=False)


class ChildAchievement(Base):
    """An achievement permanently unlocked by one child."""

    __tablename__ = "child_achievements"

    child_id: Mapped[int] = mapped_column(Integer, ForeignKey("children.id", ondelete="CASCADE"), primary_key=True)
    achievement_id: Mapped[int] = mapped_column(Integer, ForeignKey("achievements.id"), primary_key=True)
    unlocked_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)


class Reward(Base):
    """A parent-defined reward children can redeem for carrots."""

    __tablename__ = "rewards"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    carrot_cost: Mapped[int] = mapped_column(Integer, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    image_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)


class RedemptionRequest(Base):
    """A child's request for a reward; name and cost are snapshotted so history survives reward edits and deletion."""

    __tablename__ = "redemption_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    child_id: Mapped[int] = mapped_column(Integer, ForeignKey("children.id", ondelete="CASCADE"), nullable=False)
    reward_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("rewards.id", ondelete="SET NULL"), nullable=True)
    reward_name: Mapped[str] = mapped_column(String, nullable=False)
    carrot_cost: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False, default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    __table_args__ = (
        Index(
            "uq_redemption_requests_one_pending",
            "child_id",
            "reward_id",
            unique=True,
            sqlite_where=status == "pending",
        ),
    )


class Goal(Base):
    """A child's savings goal with a dollar target; progress is computed from carrots earned since created_at."""

    __tablename__ = "goals"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    child_id: Mapped[int] = mapped_column(Integer, ForeignKey("children.id", ondelete="CASCADE"), nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)
    target_dollars: Mapped[float] = mapped_column(Float, nullable=False)
    # Local time (not utcnow, unlike other created_at columns): created_at.date() is compared
    # against TaskCompletion.completion_date, which is always a local calendar date, so a UTC
    # timestamp could land on the wrong side of midnight and misclassify same-day progress.
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.now)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class PushSubscription(Base):
    """A stored Web Push subscription (endpoint + keys) for a child or device."""

    __tablename__ = "push_subscriptions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    endpoint: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    p256dh: Mapped[str] = mapped_column(Text, nullable=False)
    auth: Mapped[str] = mapped_column(Text, nullable=False)
    child_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("children.id", ondelete="CASCADE"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)


class Task(Base):
    __tablename__ = "tasks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    description: Mapped[str | None] = mapped_column(String, nullable=True)
    routine: Mapped[str] = mapped_column(String, nullable=False)
    carrot_value: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    estimated_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    schedule_mask: Mapped[int] = mapped_column(Integer, nullable=False, default=ALL_DAYS_MASK, server_default="127")
    requires_approval: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)

    completions: Mapped[list["TaskCompletion"]] = relationship(
        "TaskCompletion", back_populates="task", cascade="all, delete-orphan"
    )
    assignments: Mapped[list["TaskChildAssignment"]] = relationship(
        "TaskChildAssignment", back_populates="task", cascade="all, delete-orphan"
    )

    @property
    def assigned_child_ids(self) -> list[int]:
        """Return IDs of children explicitly assigned to this task; empty means all children."""
        return [a.child_id for a in self.assignments]

    @property
    def active_days(self) -> list[int]:
        """Return the scheduled weekdays in ascending order, using date.weekday() numbering (0 = Monday)."""
        return [day for day in range(7) if self.schedule_mask & (1 << day)]

    @active_days.setter
    def active_days(self, days: list[int]) -> None:
        self.schedule_mask = sum(1 << day for day in set(days))

    def is_scheduled_on(self, day: date) -> bool:
        """Return whether the task appears on the given date's weekday."""
        return bool(self.schedule_mask & (1 << day.weekday()))


class TaskCompletion(Base):
    """Records a single task completion for a specific child on a specific date; 'pending' ones await a parent check and carry no carrots yet."""

    __tablename__ = "task_completions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    task_id: Mapped[int] = mapped_column(Integer, ForeignKey("tasks.id"), nullable=False)
    child_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("children.id", ondelete="CASCADE"), nullable=True)
    completion_date: Mapped[date] = mapped_column(Date, nullable=False)
    awarded_carrots: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    status: Mapped[str] = mapped_column(String, nullable=False, default="approved", server_default="approved")
    completed_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)

    task: Mapped["Task"] = relationship("Task", back_populates="completions")
    child: Mapped["Child | None"] = relationship("Child", back_populates="completions")

    __table_args__ = (
        UniqueConstraint("task_id", "completion_date", "child_id"),
        Index("ix_task_completions_child_date_task", "child_id", "completion_date", "task_id"),
        Index(
            "uq_task_completions_without_child",
            "task_id",
            "completion_date",
            unique=True,
            sqlite_where=child_id.is_(None),
        ),
    )


class BonusChore(Base):
    """A one-off chore for a single date, for one child or (child_id None) every child; kept out of routine math."""

    __tablename__ = "bonus_chores"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String, nullable=False)
    carrot_value: Mapped[int] = mapped_column(Integer, nullable=False)
    chore_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    child_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("children.id", ondelete="CASCADE"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)

    completions: Mapped[list["BonusChoreCompletion"]] = relationship(
        "BonusChoreCompletion", cascade="all, delete-orphan", passive_deletes=True
    )

    @property
    def completed_child_ids(self) -> list[int]:
        """Return IDs of children who have completed this chore."""
        return [c.child_id for c in self.completions]


class BonusChoreCompletion(Base):
    """One child's completion of a bonus chore, with the carrots credited at the time."""

    __tablename__ = "bonus_chore_completions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bonus_chore_id: Mapped[int] = mapped_column(Integer, ForeignKey("bonus_chores.id", ondelete="CASCADE"), nullable=False)
    child_id: Mapped[int] = mapped_column(Integer, ForeignKey("children.id", ondelete="CASCADE"), nullable=False)
    awarded_carrots: Mapped[int] = mapped_column(Integer, nullable=False)
    completed_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)

    __table_args__ = (UniqueConstraint("bonus_chore_id", "child_id"),)


class CarrotAdjustment(Base):
    """A parent's manual change to a child's balance: positive adds earned carrots, negative deducts."""

    __tablename__ = "carrot_adjustments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    child_id: Mapped[int] = mapped_column(Integer, ForeignKey("children.id", ondelete="CASCADE"), nullable=False)
    amount: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str] = mapped_column(String, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)

    __table_args__ = (Index("ix_carrot_adjustments_child_created", "child_id", "created_at"),)


class AllowancePayout(Base):
    """A record of carrots cashed out for real money; cents is fixed at the conversion rate in effect when paid."""

    __tablename__ = "allowance_payouts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    child_id: Mapped[int] = mapped_column(Integer, ForeignKey("children.id", ondelete="CASCADE"), nullable=False)
    carrots: Mapped[int] = mapped_column(Integer, nullable=False)
    cents: Mapped[int] = mapped_column(Integer, nullable=False)
    payout_date: Mapped[date] = mapped_column(Date, nullable=False)
    note: Mapped[str | None] = mapped_column(String, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.utcnow)

    __table_args__ = (Index("ix_allowance_payouts_child_date", "child_id", "payout_date"),)
