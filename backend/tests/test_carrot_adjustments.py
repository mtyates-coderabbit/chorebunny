import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text

from app import achievements, crud, schemas
from app.config import settings


@pytest.fixture()
def alice(db):
    return crud.create_child(db, schemas.ChildCreate(name="Alice"))


def adjust(client, child_id, amount, reason="Helped with groceries"):
    return client.post(f"/api/children/{child_id}/adjustments", json={"amount": amount, "reason": reason})


def balance(client, child_id):
    return client.get(f"/api/children/{child_id}/balance").json()


def test_positive_adjustment_adds_earned_carrots(client, alice):
    response = adjust(client, alice.id, 5)
    assert response.status_code == 201
    assert response.json() | {"id": 0, "created_at": ""} == {
        "id": 0, "child_id": alice.id, "amount": 5, "reason": "Helped with groceries", "created_at": "",
    }
    after = balance(client, alice.id)
    assert (after["current_balance"], after["lifetime_earned"], after["lifetime_redeemed"]) == (5, 5, 0)


def test_deduction_lowers_balance_but_not_lifetime_earned(client, alice):
    adjust(client, alice.id, 8)
    assert adjust(client, alice.id, -3, "Left bike in the rain").status_code == 201
    after = balance(client, alice.id)
    assert (after["current_balance"], after["lifetime_earned"]) == (5, 8)


def test_deduction_cannot_go_below_zero(client, alice):
    adjust(client, alice.id, 2)
    response = adjust(client, alice.id, -3, "Too much")
    assert response.status_code == 409
    assert "below zero" in response.json()["detail"]
    assert balance(client, alice.id)["current_balance"] == 2
    assert [a["amount"] for a in client.get(f"/api/children/{alice.id}/adjustments").json()] == [2]
    assert adjust(client, alice.id, -2, "Exactly all").status_code == 201
    assert balance(client, alice.id)["current_balance"] == 0


def test_deduction_on_a_new_child_is_rejected(client, alice):
    assert adjust(client, alice.id, -1).status_code == 409


@pytest.mark.parametrize("payload", [
    {"amount": 0, "reason": "Nothing"},
    {"amount": 5, "reason": "  "},
    {"amount": 5},
    {"amount": 5, "reason": "x" * 101},
    {"amount": 1001, "reason": "Too big"},
])
def test_invalid_adjustments_are_rejected(client, alice, payload):
    assert client.post(f"/api/children/{alice.id}/adjustments", json=payload).status_code == 422


def test_unknown_child_is_404(client):
    assert adjust(client, 999, 5).status_code == 404
    assert client.get("/api/children/999/adjustments").status_code == 404


def test_history_is_newest_first_and_limited(client, alice):
    for amount in (1, 2, 3):
        adjust(client, alice.id, amount, f"Reason {amount}")
    history = client.get(f"/api/children/{alice.id}/adjustments", params={"limit": 2}).json()
    assert [(a["amount"], a["reason"]) for a in history] == [(3, "Reason 3"), (2, "Reason 2")]


def test_positive_adjustments_count_toward_carrot_achievement(client, db, alice):
    achievements.seed_achievements(db)
    db.commit()
    adjust(client, alice.id, 100, "Birthday bonus")
    names = {a.name for a in crud.get_achievements(db, alice.id) if a.unlocked}
    assert names == {"100 Carrots Earned"}


def test_deleting_child_removes_their_ledger(client, db, alice):
    adjust(client, alice.id, 5)
    crud.delete_child(db, alice.id)
    assert db.execute(text("SELECT count(*) FROM carrot_adjustments")).scalar_one() == 0


def test_migration_round_trip_keeps_balances(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'adjustments.db'}"
    monkeypatch.setattr(settings, "database_url", url)
    config = Config("alembic.ini")
    command.upgrade(config, "d7e8f9a0b1c2")
    engine = create_engine(url)
    try:
        with engine.begin() as connection:
            connection.execute(text("INSERT INTO children (id, name, created_at) VALUES (1, 'Alice', CURRENT_TIMESTAMP)"))
            connection.execute(text("INSERT INTO child_balances (child_id, lifetime_earned, current_balance) VALUES (1, 7, 7)"))
            connection.execute(text(
                "INSERT INTO carrot_adjustments (child_id, amount, reason, created_at) VALUES (1, 7, 'Bonus', CURRENT_TIMESTAMP)"
            ))
        command.downgrade(config, "c6d7e8f9a0b1")
        with engine.connect() as connection:
            assert not inspect(connection).has_table("carrot_adjustments")
            assert connection.execute(text("SELECT current_balance FROM child_balances")).scalar_one() == 7
        command.upgrade(config, "d7e8f9a0b1c2")
        with engine.connect() as connection:
            assert connection.execute(text("SELECT count(*) FROM carrot_adjustments")).scalar_one() == 0
    finally:
        engine.dispose()
