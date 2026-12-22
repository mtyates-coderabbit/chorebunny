from datetime import date, timedelta

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text

from app import achievements, crud, models, schemas
from app.config import settings


TODAY = date.today()
MONDAY = date(2026, 11, 2)
WEEKDAYS = [0, 1, 2, 3, 4]


def make_task(db, routine="morning", days=None, carrot_value=1, name="Chore"):
    data = schemas.TaskCreate(name=name, routine=routine, carrot_value=carrot_value)
    if days is not None:
        data.active_days = days
    return crud.create_task(db, data)


def every_day_but(day: date) -> list[int]:
    return [weekday for weekday in range(7) if weekday != day.weekday()]


class TestScheduleApi:
    def test_new_task_defaults_to_every_day(self, client):
        response = client.post("/api/tasks", json={"name": "Brush", "routine": "morning"})
        assert response.status_code == 201
        assert response.json()["active_days"] == [0, 1, 2, 3, 4, 5, 6]

    def test_create_and_update_schedule(self, client):
        created = client.post("/api/tasks", json={"name": "Trash", "routine": "evening", "active_days": [1, 1]}).json()
        assert created["active_days"] == [1]
        updated = client.put(f"/api/tasks/{created['id']}", json={"active_days": WEEKDAYS})
        assert updated.json()["active_days"] == WEEKDAYS
        renamed = client.put(f"/api/tasks/{created['id']}", json={"name": "Bins"})
        assert renamed.json()["active_days"] == WEEKDAYS

    @pytest.mark.parametrize("days", [[], [7], [-1], None])
    def test_invalid_schedules_are_rejected(self, client, morning_task, days):
        assert client.post("/api/tasks", json={"name": "X", "routine": "morning", "active_days": days}).status_code == 422
        assert client.put(f"/api/tasks/{morning_task.id}", json={"active_days": days}).status_code == 422

    def test_toggle_on_unscheduled_day_is_rejected(self, client, db):
        task = make_task(db, days=WEEKDAYS)
        saturday = MONDAY + timedelta(days=5)
        response = client.post("/api/completions/toggle", json={"task_id": task.id, "completion_date": saturday.isoformat()})
        assert response.status_code == 409
        assert db.query(models.TaskCompletion).count() == 0

    def test_existing_completion_can_be_undone_after_schedule_change(self, db):
        child = crud.create_child(db, schemas.ChildCreate(name="Alice"))
        task = make_task(db, carrot_value=3)
        crud.toggle_completion(db, task.id, MONDAY, child.id)
        crud.update_task(db, task.id, schemas.TaskUpdate(active_days=[3]))
        assert crud.toggle_completion(db, task.id, MONDAY, child.id).action == "deleted"
        assert crud.get_balance(db, child.id).current_balance == 0


class TestScheduledSummaries:
    def test_daily_summary_only_counts_scheduled_tasks(self, db):
        everyday = make_task(db, carrot_value=1)
        make_task(db, days=[5, 6], carrot_value=4, name="Weekend")
        crud.toggle_completion(db, everyday.id, MONDAY)
        monday = crud.get_daily_summary(db, MONDAY)
        assert (monday.morning.total_count, monday.morning.total_carrots, monday.earned_carrots) == (1, 1, 1)
        saturday = crud.get_daily_summary(db, MONDAY + timedelta(days=5))
        assert (saturday.morning.total_count, saturday.morning.total_carrots) == (2, 5)

    def test_range_summary_totals_follow_weekday(self, db):
        make_task(db, carrot_value=1)
        weekend = make_task(db, days=[5, 6], carrot_value=4, name="Weekend")
        crud.toggle_completion(db, weekend.id, MONDAY + timedelta(days=5))
        crud.update_task(db, weekend.id, schemas.TaskUpdate(active_days=[6]))
        summary = crud.get_range_summary(db, MONDAY, MONDAY + timedelta(days=6))
        assert [day.total_carrots for day in summary.days] == [1, 1, 1, 1, 1, 1, 5]
        assert summary.days[5].earned_carrots == 0
        assert next(s for s in summary.task_stats if s.task_id == weekend.id).count == 0

    def test_range_summary_combines_schedules_with_child_assignments(self, db):
        alice = crud.create_child(db, schemas.ChildCreate(name="Alice"))
        bob = crud.create_child(db, schemas.ChildCreate(name="Bob"))
        make_task(db, carrot_value=1)
        alice_weekend = make_task(db, days=[5, 6], carrot_value=2, name="Alice weekend")
        crud.set_task_assignments(db, alice_weekend.id, [alice.id])
        saturday = MONDAY + timedelta(days=5)
        household = crud.get_range_summary(db, MONDAY, saturday)
        assert [household.days[0].total_carrots, household.days[5].total_carrots] == [2, 4]
        assert crud.get_range_summary(db, saturday, saturday, child_id=alice.id).days[0].total_carrots == 3
        assert crud.get_range_summary(db, saturday, saturday, child_id=bob.id).days[0].total_carrots == 1
        assert crud.get_daily_summary(db, saturday, child_id=bob.id).morning.total_count == 1


class TestScheduledStreaks:
    def test_unscheduled_day_does_not_break_streak(self, db):
        task = make_task(db, days=every_day_but(TODAY - timedelta(days=1)))
        crud.toggle_completion(db, task.id, TODAY)
        crud.toggle_completion(db, task.id, TODAY - timedelta(days=2))
        streak = crud.get_streaks(db)
        assert (streak.current_streak, streak.longest_streak) == (2, 2)

    def test_missed_scheduled_day_breaks_streak(self, db):
        task = make_task(db)
        crud.toggle_completion(db, task.id, TODAY)
        crud.toggle_completion(db, task.id, TODAY - timedelta(days=2))
        streak = crud.get_streaks(db)
        assert (streak.current_streak, streak.longest_streak) == (1, 1)

    def test_streak_survives_unscheduled_today(self, db):
        task = make_task(db, days=every_day_but(TODAY))
        crud.toggle_completion(db, task.id, TODAY - timedelta(days=1))
        assert crud.get_streaks(db).current_streak == 1

    def test_completion_on_now_unscheduled_day_is_ignored(self, db):
        task = make_task(db)
        crud.toggle_completion(db, task.id, TODAY)
        crud.update_task(db, task.id, schemas.TaskUpdate(active_days=every_day_but(TODAY)))
        assert crud.get_streaks(db).last_completion_date is None

    def test_child_streak_ignores_other_childs_schedule(self, db):
        alice = crud.create_child(db, schemas.ChildCreate(name="Alice"))
        bob = crud.create_child(db, schemas.ChildCreate(name="Bob"))
        yesterday = TODAY - timedelta(days=1)
        shared = make_task(db, days=every_day_but(yesterday))
        alice_only = make_task(db, days=[yesterday.weekday()], name="Alice only")
        crud.set_task_assignments(db, alice_only.id, [alice.id])
        crud.toggle_completion(db, shared.id, TODAY, bob.id)
        crud.toggle_completion(db, shared.id, TODAY - timedelta(days=2), bob.id)
        crud.toggle_completion(db, shared.id, TODAY, alice.id)
        crud.toggle_completion(db, shared.id, TODAY - timedelta(days=2), alice.id)
        assert crud.get_streaks(db, child_id=bob.id).current_streak == 2
        assert crud.get_streaks(db, child_id=alice.id).current_streak == 1


class TestScheduledAchievements:
    @pytest.fixture(autouse=True)
    def definitions(self, db):
        achievements.seed_achievements(db)
        db.commit()

    def unlocked(self, db, child_id, as_of):
        return {a.name for a in achievements.evaluate_achievements(db, child_id, as_of)}

    def test_weekday_routine_streak_spans_weekend(self, db):
        child = crud.create_child(db, schemas.ChildCreate(name="Alice"))
        task = make_task(db, days=WEEKDAYS)
        school_days = [MONDAY + timedelta(days=offset) for offset in (0, 1, 2, 3, 4, 7, 8)]
        db.add_all(models.TaskCompletion(task_id=task.id, child_id=child.id, completion_date=day) for day in school_days)
        db.commit()
        assert "7-Day Streak" in self.unlocked(db, child.id, school_days[-1])

    def test_full_day_only_requires_that_days_tasks(self, db):
        child = crud.create_child(db, schemas.ChildCreate(name="Alice"))
        daily = make_task(db)
        make_task(db, days=[5], name="Saturday only")
        db.add(models.TaskCompletion(task_id=daily.id, child_id=child.id, completion_date=MONDAY))
        db.commit()
        assert "First Full Routine" in self.unlocked(db, child.id, MONDAY)

    def test_missing_a_scheduled_task_breaks_achievement_streak(self, db):
        child = crud.create_child(db, schemas.ChildCreate(name="Alice"))
        daily = make_task(db)
        make_task(db, days=[2], name="Wednesday only")
        days = [MONDAY + timedelta(days=offset) for offset in range(7)]
        db.add_all(models.TaskCompletion(task_id=daily.id, child_id=child.id, completion_date=day) for day in days)
        db.commit()
        assert "7-Day Streak" not in self.unlocked(db, child.id, days[-1])


def test_migration_defaults_existing_tasks_to_every_day_and_round_trips(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'schedules.db'}"
    monkeypatch.setattr(settings, "database_url", url)
    config = Config("alembic.ini")
    command.upgrade(config, "f3a4b5c6d7e8")
    engine = create_engine(url)
    try:
        with engine.begin() as connection:
            connection.execute(text("INSERT INTO children (id, name, created_at) VALUES (1, 'Alice', CURRENT_TIMESTAMP)"))
            connection.execute(text(
                "INSERT INTO tasks (id, name, routine, carrot_value, is_active, sort_order, created_at)"
                " VALUES (1, 'Existing', 'morning', 2, 1, 0, CURRENT_TIMESTAMP)"
            ))
            connection.execute(text("INSERT INTO task_child_assignments (task_id, child_id) VALUES (1, 1)"))
            connection.execute(text(
                "INSERT INTO task_completions (task_id, child_id, completion_date, awarded_carrots, completed_at)"
                " VALUES (1, 1, '2026-11-02', 2, CURRENT_TIMESTAMP)"
            ))
        command.upgrade(config, "a4b5c6d7e8f9")
        with engine.connect() as connection:
            assert connection.execute(text("SELECT schedule_mask FROM tasks")).scalar_one() == 127
        command.downgrade(config, "f3a4b5c6d7e8")
        command.upgrade(config, "a4b5c6d7e8f9")
        with engine.connect() as connection:
            assert connection.execute(text("SELECT id, name, schedule_mask FROM tasks")).one() == (1, "Existing", 127)
            assert connection.execute(text("SELECT task_id, child_id FROM task_child_assignments")).one() == (1, 1)
            assert connection.execute(text("SELECT count(*) FROM task_completions")).scalar_one() == 1
    finally:
        engine.dispose()
