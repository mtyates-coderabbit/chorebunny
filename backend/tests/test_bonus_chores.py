from datetime import date, timedelta

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text

from app import achievements, crud, models, schemas
from app.config import settings


TODAY = date.today()


@pytest.fixture()
def alice(db):
    return crud.create_child(db, schemas.ChildCreate(name="Alice"))


@pytest.fixture()
def bob(db):
    return crud.create_child(db, schemas.ChildCreate(name="Bob"))


def create(client, **fields):
    payload = {"name": "Wash the car", "carrot_value": 3, "chore_date": TODAY.isoformat(), **fields}
    return client.post("/api/bonus-chores", json=payload)


def toggle(client, chore_id, child_id):
    return client.post(f"/api/bonus-chores/{chore_id}/toggle", json={"child_id": child_id})


def balance(client, child_id):
    return client.get(f"/api/children/{child_id}/balance").json()


class TestBonusChoreCrud:
    def test_create_for_one_child_or_everyone(self, client, alice):
        own = create(client, child_id=alice.id)
        everyone = create(client, name="Rake leaves")
        assert own.status_code == everyone.status_code == 201
        assert own.json() | {"id": 0, "created_at": ""} == {
            "id": 0, "name": "Wash the car", "carrot_value": 3, "chore_date": TODAY.isoformat(),
            "child_id": alice.id, "created_at": "", "completed_child_ids": [],
        }
        assert everyone.json()["child_id"] is None

    @pytest.mark.parametrize("fields", [{"carrot_value": 0}, {"carrot_value": 11}, {"name": " "}, {"chore_date": "soon"}])
    def test_invalid_payloads_are_rejected(self, client, fields):
        assert create(client, **fields).status_code == 422

    def test_unknown_child_is_404(self, client, alice):
        assert create(client, child_id=999).status_code == 404
        chore = create(client).json()
        assert client.put(f"/api/bonus-chores/{chore['id']}", json={"child_id": 999}).status_code == 404

    def test_list_filters_by_date_and_child(self, client, alice, bob):
        mine = create(client, child_id=alice.id).json()
        shared = create(client, name="Shared").json()
        create(client, name="Bob's", child_id=bob.id)
        create(client, name="Yesterday", chore_date=(TODAY - timedelta(days=1)).isoformat(), child_id=alice.id)
        listed = client.get("/api/bonus-chores", params={"date": TODAY.isoformat(), "child_id": alice.id}).json()
        assert [c["id"] for c in listed] == [mine["id"], shared["id"]]
        assert [c["name"] for c in client.get("/api/bonus-chores").json()][-1] == "Yesterday"

    def test_edit_fields_and_open_to_everyone(self, client, alice):
        chore = create(client, child_id=alice.id).json()
        updated = client.put(f"/api/bonus-chores/{chore['id']}", json={"name": "Wash both cars", "carrot_value": 5, "child_id": None})
        assert updated.status_code == 200
        assert (updated.json()["name"], updated.json()["carrot_value"], updated.json()["child_id"]) == ("Wash both cars", 5, None)
        assert client.put(f"/api/bonus-chores/{chore['id']}", json={"name": None}).status_code == 422
        assert client.put("/api/bonus-chores/999", json={"name": "x"}).status_code == 404

    def test_delete_uncompleted_but_keep_completed_history(self, client, alice):
        fresh = create(client).json()
        done = create(client, name="Done", chore_date=(TODAY - timedelta(days=3)).isoformat()).json()
        toggle(client, done["id"], alice.id)
        assert client.delete(f"/api/bonus-chores/{fresh['id']}").status_code == 204
        assert client.delete(f"/api/bonus-chores/{done['id']}").status_code == 409
        assert client.delete("/api/bonus-chores/999").status_code == 404
        assert [c["id"] for c in client.get("/api/bonus-chores").json()] == [done["id"]]

    def test_deleting_a_child_removes_their_chores_and_completions(self, client, db, alice):
        chore = create(client, child_id=alice.id).json()
        toggle(client, chore["id"], alice.id)
        crud.delete_child(db, alice.id)
        assert db.query(models.BonusChore).count() == 0
        assert db.query(models.BonusChoreCompletion).count() == 0


class TestBonusChoreCompletion:
    def test_completion_credits_and_undo_debits_stored_award(self, client, alice):
        chore = create(client, child_id=alice.id).json()
        assert toggle(client, chore["id"], alice.id).json()["action"] == "created"
        assert balance(client, alice.id)["current_balance"] == 3
        client.put(f"/api/bonus-chores/{chore['id']}", json={"carrot_value": 9})
        assert client.get("/api/bonus-chores").json()[0]["completed_child_ids"] == [alice.id]
        assert toggle(client, chore["id"], alice.id).json()["action"] == "deleted"
        after = balance(client, alice.id)
        assert (after["current_balance"], after["lifetime_earned"]) == (0, 3)

    def test_everyone_chore_is_completed_per_child(self, client, alice, bob):
        chore = create(client).json()
        toggle(client, chore["id"], alice.id)
        toggle(client, chore["id"], bob.id)
        assert sorted(client.get("/api/bonus-chores").json()[0]["completed_child_ids"]) == [alice.id, bob.id]
        assert balance(client, alice.id)["current_balance"] == balance(client, bob.id)["current_balance"] == 3

    def test_other_childs_chore_and_missing_rows(self, client, alice, bob):
        chore = create(client, child_id=alice.id).json()
        assert toggle(client, chore["id"], bob.id).status_code == 409
        assert toggle(client, chore["id"], 999).status_code == 404
        assert toggle(client, 999, alice.id).status_code == 404
        assert client.post(f"/api/bonus-chores/{chore['id']}/toggle", json={}).status_code == 422

    def test_bonus_carrots_count_toward_goals(self, client, db, alice):
        crud.create_goal(db, schemas.GoalCreate(child_id=alice.id, name="Lego", target_dollars=1))
        chore = create(client, child_id=alice.id, carrot_value=10).json()
        toggle(client, chore["id"], alice.id)
        assert crud.get_goals(db, alice.id)[0].earned_dollars == round(10 / 15, 2)


class TestBonusChoresStayOutOfRoutines:
    @pytest.fixture(autouse=True)
    def definitions(self, db):
        achievements.seed_achievements(db)
        db.commit()

    def test_not_in_summaries_or_streaks(self, client, db, alice, morning_task):
        chore = create(client, child_id=alice.id).json()
        toggle(client, chore["id"], alice.id)
        summary = crud.get_daily_summary(db, TODAY, child_id=alice.id)
        assert (summary.earned_carrots, summary.total_carrots, summary.morning.total_count) == (0, 1, 1)
        assert crud.get_range_summary(db, TODAY, TODAY, child_id=alice.id).days[0].earned_carrots == 0
        assert crud.get_streaks(db, child_id=alice.id).current_streak == 0

    def test_routine_achievements_ignore_bonus_but_carrots_count(self, client, db, alice, morning_task):
        crud.get_or_create_balance(db, alice.id)
        db.query(models.ChildBalance).filter_by(child_id=alice.id).update({"lifetime_earned": 95, "current_balance": 95})
        db.commit()
        chore = create(client, child_id=alice.id, carrot_value=5).json()
        unlocked = {a["name"] for a in toggle(client, chore["id"], alice.id).json()["newly_unlocked"]}
        assert unlocked == {"100 Carrots Earned"}


def test_migration_round_trip_keeps_existing_data(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'bonus.db'}"
    monkeypatch.setattr(settings, "database_url", url)
    config = Config("alembic.ini")
    command.upgrade(config, "b5c6d7e8f9a0")
    engine = create_engine(url)
    try:
        with engine.begin() as connection:
            connection.execute(text("INSERT INTO children (id, name, created_at) VALUES (1, 'Alice', CURRENT_TIMESTAMP)"))
            connection.execute(text(
                "INSERT INTO bonus_chores (id, name, carrot_value, chore_date, child_id, created_at)"
                " VALUES (1, 'Wash car', 3, '2026-11-02', 1, CURRENT_TIMESTAMP)"
            ))
            connection.execute(text(
                "INSERT INTO bonus_chore_completions (bonus_chore_id, child_id, awarded_carrots, completed_at)"
                " VALUES (1, 1, 3, CURRENT_TIMESTAMP)"
            ))
        command.downgrade(config, "a4b5c6d7e8f9")
        with engine.connect() as connection:
            assert not inspect(connection).has_table("bonus_chores")
            assert connection.execute(text("SELECT name FROM children")).scalar_one() == "Alice"
        command.upgrade(config, "b5c6d7e8f9a0")
        with engine.connect() as connection:
            assert connection.execute(text("SELECT count(*) FROM bonus_chores")).scalar_one() == 0
    finally:
        engine.dispose()
