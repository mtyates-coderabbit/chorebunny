from datetime import date

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text

from app import achievements, crud, schemas
from app.config import settings


TODAY = date.today()


@pytest.fixture(autouse=True)
def definitions(db):
    achievements.seed_achievements(db)
    db.commit()


@pytest.fixture()
def alice(db):
    return crud.create_child(db, schemas.ChildCreate(name="Alice"))


@pytest.fixture()
def checked_task(db):
    return crud.create_task(db, schemas.TaskCreate(name="Clean room", routine="morning", carrot_value=3, requires_approval=True))


def toggle(client, task_id, child_id=None):
    return client.post("/api/completions/toggle", json={"task_id": task_id, "child_id": child_id, "completion_date": TODAY.isoformat()})


def balance(client, child_id):
    return client.get(f"/api/children/{child_id}/balance").json()["current_balance"]


class TestApprovalFlag:
    def test_flag_defaults_off_and_can_be_changed(self, client):
        task = client.post("/api/tasks", json={"name": "Brush", "routine": "morning"}).json()
        assert task["requires_approval"] is False
        updated = client.put(f"/api/tasks/{task['id']}", json={"requires_approval": True}).json()
        assert updated["requires_approval"] is True
        assert client.put(f"/api/tasks/{task['id']}", json={"requires_approval": None}).status_code == 422

    def test_unflagged_task_still_credits_immediately(self, client, alice, morning_task):
        result = toggle(client, morning_task.id, alice.id).json()
        assert result["completion"]["status"] == "approved"
        assert {a["name"] for a in result["newly_unlocked"]} >= {"First Chore"}
        assert balance(client, alice.id) == 1
        assert client.get("/api/completions/pending").json() == []


class TestPendingCompletion:
    def test_completion_is_pending_without_carrots_or_credit(self, client, db, alice, checked_task):
        result = toggle(client, checked_task.id, alice.id).json()
        assert result["completion"]["status"] == "pending"
        assert result["newly_unlocked"] == []
        assert balance(client, alice.id) == 0
        listed = client.get("/api/completions", params={"date": TODAY.isoformat(), "child_id": alice.id}).json()
        assert [c["status"] for c in listed] == ["pending"]
        assert crud.get_daily_summary(db, TODAY, child_id=alice.id).earned_carrots == 0
        assert crud.get_range_summary(db, TODAY, TODAY, child_id=alice.id).days[0].earned_carrots == 0
        assert crud.get_streaks(db, child_id=alice.id).current_streak == 0

    def test_queue_lists_pending_with_task_details(self, client, alice, checked_task):
        completion = toggle(client, checked_task.id, alice.id).json()["completion"]
        queue = client.get("/api/completions/pending").json()
        assert queue == [{
            "id": completion["id"], "task_id": checked_task.id, "task_name": "Clean room", "routine": "morning",
            "carrot_value": 3, "child_id": alice.id, "completion_date": TODAY.isoformat(),
            "completed_at": completion["completed_at"],
        }]

    def test_child_can_undo_pending_completion(self, client, alice, checked_task):
        toggle(client, checked_task.id, alice.id)
        assert toggle(client, checked_task.id, alice.id).json()["action"] == "deleted"
        assert balance(client, alice.id) == 0
        assert client.get("/api/completions/pending").json() == []

    def test_household_completion_needs_no_check(self, client, checked_task):
        assert toggle(client, checked_task.id).json()["completion"]["status"] == "approved"


class TestApproveAndReject:
    def test_approve_credits_current_value_and_unlocks(self, client, db, alice, checked_task):
        completion = toggle(client, checked_task.id, alice.id).json()["completion"]
        client.put(f"/api/tasks/{checked_task.id}", json={"carrot_value": 4})
        approved = client.post(f"/api/completions/{completion['id']}/approve")
        assert approved.status_code == 200
        assert approved.json()["completion"]["status"] == "approved"
        assert {a["name"] for a in approved.json()["newly_unlocked"]} == {"First Chore", "First Full Routine"}
        assert balance(client, alice.id) == 4
        db.expire_all()
        assert crud.get_daily_summary(db, TODAY, child_id=alice.id).earned_carrots == 4
        assert crud.get_streaks(db, child_id=alice.id).current_streak == 1
        assert client.get("/api/completions/pending").json() == []
        assert toggle(client, checked_task.id, alice.id).json()["action"] == "deleted"
        assert balance(client, alice.id) == 0

    def test_reject_returns_task_to_not_done(self, client, alice, checked_task):
        completion = toggle(client, checked_task.id, alice.id).json()["completion"]
        assert client.post(f"/api/completions/{completion['id']}/reject").status_code == 204
        assert client.get("/api/completions", params={"date": TODAY.isoformat(), "child_id": alice.id}).json() == []
        assert balance(client, alice.id) == 0
        assert toggle(client, checked_task.id, alice.id).json()["completion"]["status"] == "pending"

    @pytest.mark.parametrize("action", ["approve", "reject"])
    def test_only_pending_completions_can_be_resolved(self, client, alice, morning_task, checked_task, action):
        approved = toggle(client, morning_task.id, alice.id).json()["completion"]
        assert client.post(f"/api/completions/{approved['id']}/{action}").status_code == 409
        assert client.post(f"/api/completions/999/{action}").status_code == 404
        pending = toggle(client, checked_task.id, alice.id).json()["completion"]
        assert client.post(f"/api/completions/{pending['id']}/approve").status_code == 200
        assert client.post(f"/api/completions/{pending['id']}/{action}").status_code == 409
        assert balance(client, alice.id) == 4


def test_migration_approves_existing_completions_and_discards_pending_on_downgrade(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'approval.db'}"
    monkeypatch.setattr(settings, "database_url", url)
    config = Config("alembic.ini")
    command.upgrade(config, "b5c6d7e8f9a0")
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
                "INSERT INTO task_completions (id, task_id, child_id, completion_date, awarded_carrots, completed_at)"
                " VALUES (1, 1, 1, '2026-11-02', 2, CURRENT_TIMESTAMP)"
            ))
        command.upgrade(config, "c6d7e8f9a0b1")
        with engine.begin() as connection:
            assert connection.execute(text("SELECT requires_approval FROM tasks")).scalar_one() == 0
            assert connection.execute(text("SELECT status FROM task_completions")).scalar_one() == "approved"
            connection.execute(text(
                "INSERT INTO task_completions (id, task_id, child_id, completion_date, status, completed_at)"
                " VALUES (2, 1, 1, '2026-11-03', 'pending', CURRENT_TIMESTAMP)"
            ))
        command.downgrade(config, "b5c6d7e8f9a0")
        with engine.connect() as connection:
            assert connection.execute(text("SELECT id, awarded_carrots FROM task_completions")).all() == [(1, 2)]
            assert connection.execute(text("SELECT task_id, child_id FROM task_child_assignments")).one() == (1, 1)
        command.upgrade(config, "c6d7e8f9a0b1")
        with engine.connect() as connection:
            assert connection.execute(text("SELECT status FROM task_completions")).scalar_one() == "approved"
    finally:
        engine.dispose()
