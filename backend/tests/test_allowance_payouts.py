from datetime import date

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text

from app import crud, schemas
from app.config import settings


@pytest.fixture()
def alice(db):
    child = crud.create_child(db, schemas.ChildCreate(name="Alice"))
    crud.create_carrot_adjustment(db, child.id, schemas.CarrotAdjustmentCreate(amount=100, reason="Saved up"))
    return child


def pay(client, child_id, carrots, **fields):
    return client.post(f"/api/children/{child_id}/payouts", json={"carrots": carrots, **fields})


def test_payout_converts_at_current_rate_and_deducts_as_redeemed(client, alice):
    response = pay(client, alice.id, 30, note="  Pocket money  ", payout_date="2026-11-07")
    assert response.status_code == 201
    assert response.json() | {"id": 0, "created_at": ""} == {
        "id": 0, "child_id": alice.id, "carrots": 30, "dollars": 2.0, "payout_date": "2026-11-07",
        "note": "Pocket money", "created_at": "",
    }
    balance = client.get(f"/api/children/{alice.id}/balance").json()
    assert (balance["current_balance"], balance["lifetime_earned"], balance["lifetime_redeemed"]) == (70, 100, 30)


def test_payout_defaults_to_today_without_note(client, alice):
    payout = pay(client, alice.id, 10, note="   ").json()
    assert (payout["payout_date"], payout["note"]) == (date.today().isoformat(), None)


@pytest.mark.parametrize("rate,carrots,dollars", [(15, 10, 0.67), (15, 1, 0.07), (8, 1, 0.13), (3, 1, 0.33), (200, 1, 0.01)])
def test_dollars_round_half_up_to_the_cent(client, db, alice, rate, carrots, dollars):
    crud.update_settings(db, schemas.SettingsUpdate(carrots_per_dollar=rate))
    assert pay(client, alice.id, carrots).json()["dollars"] == dollars


def test_payout_cannot_exceed_balance(client, alice):
    response = pay(client, alice.id, 101)
    assert response.status_code == 409
    assert client.get(f"/api/children/{alice.id}/balance").json()["current_balance"] == 100
    assert client.get(f"/api/children/{alice.id}/payouts").json()["payouts"] == []
    assert pay(client, alice.id, 100).status_code == 201


def test_rate_change_does_not_rewrite_history(client, db, alice):
    pay(client, alice.id, 30)
    crud.update_settings(db, schemas.SettingsUpdate(carrots_per_dollar=10))
    pay(client, alice.id, 30)
    history = client.get(f"/api/children/{alice.id}/payouts").json()
    assert [p["dollars"] for p in history["payouts"]] == [3.0, 2.0]
    assert (history["lifetime_carrots"], history["lifetime_dollars"]) == (60, 5.0)


def test_history_newest_first_with_limit_and_lifetime_totals(client, alice):
    pay(client, alice.id, 15, payout_date="2026-11-01")
    pay(client, alice.id, 30, payout_date="2026-11-14")
    pay(client, alice.id, 15, payout_date="2026-11-07")
    history = client.get(f"/api/children/{alice.id}/payouts", params={"limit": 1}).json()
    assert [p["payout_date"] for p in history["payouts"]] == ["2026-11-14"]
    assert (history["lifetime_carrots"], history["lifetime_dollars"]) == (60, 4.0)


def test_new_child_has_empty_history(client, db):
    child = crud.create_child(db, schemas.ChildCreate(name="Bob"))
    assert client.get(f"/api/children/{child.id}/payouts").json() == {"lifetime_carrots": 0, "lifetime_dollars": 0.0, "payouts": []}


@pytest.mark.parametrize("payload", [{"carrots": 0}, {"carrots": -5}, {}, {"carrots": 5, "note": "x" * 201}, {"carrots": 5, "payout_date": "soon"}])
def test_invalid_payouts_are_rejected(client, alice, payload):
    assert client.post(f"/api/children/{alice.id}/payouts", json=payload).status_code == 422


def test_unknown_child_is_404(client):
    assert pay(client, 999, 5).status_code == 404
    assert client.get("/api/children/999/payouts").status_code == 404


def test_deleting_child_removes_payouts(client, db, alice):
    pay(client, alice.id, 15)
    crud.delete_child(db, alice.id)
    assert db.execute(text("SELECT count(*) FROM allowance_payouts")).scalar_one() == 0


def test_migration_round_trip_keeps_balances(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'payouts.db'}"
    monkeypatch.setattr(settings, "database_url", url)
    config = Config("alembic.ini")
    command.upgrade(config, "e8f9a0b1c2d3")
    engine = create_engine(url)
    try:
        with engine.begin() as connection:
            connection.execute(text("INSERT INTO children (id, name, created_at) VALUES (1, 'Alice', CURRENT_TIMESTAMP)"))
            connection.execute(text("INSERT INTO child_balances (child_id, lifetime_earned, lifetime_redeemed, current_balance) VALUES (1, 30, 15, 15)"))
            connection.execute(text(
                "INSERT INTO allowance_payouts (child_id, carrots, cents, payout_date, created_at)"
                " VALUES (1, 15, 100, '2026-11-07', CURRENT_TIMESTAMP)"
            ))
        command.downgrade(config, "d7e8f9a0b1c2")
        with engine.connect() as connection:
            assert not inspect(connection).has_table("allowance_payouts")
            assert connection.execute(text("SELECT current_balance FROM child_balances")).scalar_one() == 15
        command.upgrade(config, "e8f9a0b1c2d3")
        with engine.connect() as connection:
            assert connection.execute(text("SELECT count(*) FROM allowance_payouts")).scalar_one() == 0
    finally:
        engine.dispose()
