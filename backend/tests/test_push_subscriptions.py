from __future__ import annotations

from base64 import urlsafe_b64encode

import pytest

from tests.push_helpers import AUTH, KEY, push_key

from app import crud, schemas
from app.config import Settings
from app.models import PushSubscription


UPDATED_AUTH = urlsafe_b64encode(b"updated-auth-key").decode().rstrip("=")


def _subscription(endpoint="https://fcm.googleapis.com/abc", p256dh=KEY, auth=AUTH, child_id=None):
    return {
        "endpoint": endpoint,
        "keys": {"p256dh": p256dh, "auth": auth},
        "child_id": child_id,
    }


class TestSubscribe:
    def test_stores_a_subscription(self, client, db):
        res = client.post("/api/push/subscribe", json=_subscription())
        assert res.status_code == 200
        body = res.json()
        assert body["endpoint"] == "https://fcm.googleapis.com/abc"
        assert body["child_id"] is None
        assert db.query(PushSubscription).count() == 1

    def test_stores_subscription_for_a_child(self, client, db):
        child = crud.create_child(db, schemas.ChildCreate(name="Alice"))
        res = client.post("/api/push/subscribe", json=_subscription(child_id=child.id))
        assert res.status_code == 200
        assert res.json()["child_id"] == child.id

    def test_resubscribing_same_endpoint_updates_rather_than_duplicates(self, client, db):
        client.post("/api/push/subscribe", json=_subscription(p256dh=KEY))
        res = client.post("/api/push/subscribe", json=_subscription(p256dh=push_key(2)))
        assert res.status_code == 200
        assert db.query(PushSubscription).count() == 1
        stored = db.query(PushSubscription).one()
        assert stored.p256dh == push_key(2)

    def test_resubscribing_updates_child_association(self, client, db):
        child_a = crud.create_child(db, schemas.ChildCreate(name="Alice"))
        child_b = crud.create_child(db, schemas.ChildCreate(name="Bob"))
        client.post("/api/push/subscribe", json=_subscription(child_id=child_a.id))
        res = client.post("/api/push/subscribe", json=_subscription(child_id=child_b.id))
        assert res.json()["child_id"] == child_b.id
        assert db.query(PushSubscription).count() == 1

    @pytest.mark.parametrize("existing", [False, True])
    @pytest.mark.parametrize("missing_child_id", [0, 99999])
    def test_missing_child_rejected_before_writing(self, client, db, existing, missing_child_id):
        if existing:
            child = crud.create_child(db, schemas.ChildCreate(name="Alice"))
            original = client.post(
                "/api/push/subscribe", json=_subscription(child_id=child.id)
            ).json()
        res = client.post(
            "/api/push/subscribe",
            json=_subscription(child_id=missing_child_id, p256dh=push_key(2), auth=UPDATED_AUTH),
        )
        assert res.status_code == 404
        assert res.json() == {"detail": "Child not found"}
        if existing:
            stored = db.query(PushSubscription).one()
            assert schemas.PushSubscription.model_validate(stored).model_dump(mode="json") == original
        else:
            assert db.query(PushSubscription).count() == 0

    def test_upsert_preserves_identity_and_creation_time(self, db):
        child = crud.create_child(db, schemas.ChildCreate(name="Alice"))
        original = crud.upsert_push_subscription(
            db, schemas.PushSubscriptionCreate(**_subscription(child_id=child.id))
        )
        original_id, original_created_at = original.id, original.created_at
        updated = crud.upsert_push_subscription(
            db, schemas.PushSubscriptionCreate(**_subscription(p256dh=push_key(2), auth=UPDATED_AUTH))
        )
        assert updated.id == original_id
        assert updated.created_at == original_created_at
        assert updated.child_id is None
        stored = db.query(PushSubscription).one()
        assert stored.p256dh == push_key(2)
        assert stored.auth == UPDATED_AUTH

    def test_malformed_payload_rejected(self, client):
        assert client.post("/api/push/subscribe", json={"endpoint": "https://fcm.googleapis.com/x"}).status_code == 422
        assert client.post("/api/push/subscribe", json={"keys": {"p256dh": AUTH, "auth": "b"}}).status_code == 422
        assert client.post(
            "/api/push/subscribe",
            json={"endpoint": "https://fcm.googleapis.com/x", "keys": {"p256dh": AUTH}},
        ).status_code == 422
        assert client.post(
            "/api/push/subscribe",
            json={"endpoint": "", "keys": {"p256dh": AUTH, "auth": "b"}},
        ).status_code == 422


class TestUnsubscribe:
    def test_removes_subscription_by_endpoint(self, client, db):
        client.post("/api/push/subscribe", json=_subscription())
        res = client.request("DELETE", "/api/push/subscribe", json={"endpoint": "https://fcm.googleapis.com/abc"})
        assert res.status_code == 204
        assert db.query(PushSubscription).count() == 0

    def test_unknown_endpoint_returns_404(self, client):
        res = client.request("DELETE", "/api/push/subscribe", json={"endpoint": "https://fcm.googleapis.com/missing"})
        assert res.status_code == 404

    def test_malformed_delete_payload_rejected(self, client):
        res = client.request("DELETE", "/api/push/subscribe", json={})
        assert res.status_code == 422


class TestVapidSettings:
    def test_vapid_keys_default_to_none(self, monkeypatch):
        monkeypatch.delenv("VAPID_PUBLIC_KEY", raising=False)
        monkeypatch.delenv("VAPID_PRIVATE_KEY", raising=False)
        settings = Settings(_env_file=None)
        assert settings.vapid_public_key is None
        assert settings.vapid_private_key is None

    def test_vapid_keys_read_from_environment(self, monkeypatch):
        monkeypatch.setenv("VAPID_PUBLIC_KEY", "pub-key")
        monkeypatch.setenv("VAPID_PRIVATE_KEY", "priv-key")
        settings = Settings(_env_file=None)
        assert settings.vapid_public_key == "pub-key"
        assert settings.vapid_private_key == "priv-key"


class TestSubscriptionValidation:
    def test_rejects_invalid_keys(self, client):
        for keys in [
            {"p256dh": "!", "auth": AUTH},
            {"p256dh": KEY, "auth": "c2hvcnQ"},
            {"p256dh": "BA" + "A" * 85, "auth": AUTH},
        ]:
            payload = _subscription()
            payload["keys"] = keys
            assert client.post("/api/push/subscribe", json=payload).status_code == 422

    def test_rejects_unsupported_endpoints(self, client):
        for endpoint in ["http://fcm.googleapis.com/x", "https://localhost/x",
                         "https://fcm.googleapis.com.evil.test/x",
                         "https://user@fcm.googleapis.com/x",
                         "https://fcm.googleapis.com:8443/x"]:
            assert client.post("/api/push/subscribe", json=_subscription(endpoint=endpoint)).status_code == 422


def test_concurrent_registration_updates_one_complete_subscription(tmp_path):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier
    from sqlalchemy import create_engine
    from sqlalchemy.orm import Session
    from app.database import Base

    engine = create_engine(f"sqlite:///{tmp_path / 'subscriptions.db'}")
    Base.metadata.create_all(engine)
    barrier = Barrier(2)

    def register(number):
        with Session(engine) as session:
            barrier.wait(timeout=5)
            crud.upsert_push_subscription(session, schemas.PushSubscriptionCreate(
                endpoint="https://fcm.googleapis.com/race",
                keys={"p256dh": push_key(number), "auth": AUTH},
            ))

    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(register, (1, 2)))
        with Session(engine) as session:
            stored = session.query(PushSubscription).one()
            assert stored.p256dh in (push_key(1), push_key(2))
            assert stored.auth == AUTH
    finally:
        engine.dispose()


def test_registration_returns_its_snapshot_after_an_unsubscribe(db, monkeypatch):
    child = crud.create_child(db, schemas.ChildCreate(name="Alice"))
    data = schemas.PushSubscriptionCreate.model_validate(_subscription(child_id=child.id))
    existing = crud.upsert_push_subscription(db, data)
    commit = db.commit

    def commit_and_unsubscribe():
        commit()
        with type(db)(bind=db.get_bind()) as other:
            assert crud.delete_push_subscription(other, data.endpoint)

    monkeypatch.setattr(db, "commit", commit_and_unsubscribe)
    returned = crud.upsert_push_subscription(db, data.model_copy(update={"child_id": None}))

    assert returned.id == existing.id
    assert returned.child_id is None
    assert crud.get_push_subscriptions(db) == []


class TestVapidPublicKey:
    def test_returns_configured_key(self, client, monkeypatch):
        monkeypatch.setattr("app.config.settings.vapid_public_key", "BPublicKey_abc-123")
        res = client.get("/api/push/vapid-public-key")
        assert res.status_code == 200
        assert res.json() == {"public_key": "BPublicKey_abc-123"}

    @pytest.mark.parametrize("value", [None, ""])
    def test_returns_none_when_not_configured(self, client, monkeypatch, value):
        monkeypatch.setattr("app.config.settings.vapid_public_key", value)
        res = client.get("/api/push/vapid-public-key")
        assert res.status_code == 200
        assert res.json() == {"public_key": None}

    def test_never_exposes_private_key(self, client, monkeypatch):
        monkeypatch.setattr("app.config.settings.vapid_public_key", "public")
        monkeypatch.setattr("app.config.settings.vapid_private_key", "private-secret")
        assert "private-secret" not in client.get("/api/push/vapid-public-key").text

    def test_requires_api_key(self, client):
        res = client.get("/api/push/vapid-public-key", headers={"X-Api-Key": "wrong"})
        assert res.status_code == 401
