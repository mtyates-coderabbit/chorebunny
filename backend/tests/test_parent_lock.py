import time
from datetime import date

import pytest
from fastapi.routing import APIRoute

from app import models, parent_lock, product_import
from app.main import app

UNLOCK = "X-Parent-Unlock"


def set_pin(client, pin="1234", current=None):
    body = {"new_pin": pin} if current is None else {"new_pin": pin, "current_pin": current}
    return client.put("/api/parent-lock/pin", json=body)


def unlock(client, pin="1234"):
    return client.post("/api/parent-lock/unlock", json={"pin": pin})


def settings_rows(db):
    db.expire_all()
    return {r.key: r.value for r in db.query(models.Setting)}


def test_status_without_pin_is_unlocked(client):
    assert client.get("/api/parent-lock").json() == {
        "pin_set": False, "unlocked": True, "unlocked_until": None, "locked_until": None,
    }


def test_set_pin_stores_only_salted_hash_and_returns_token(client, db):
    response = set_pin(client)
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"token", "unlocked_until"}
    rows = settings_rows(db)
    assert "1234" not in rows.values()
    assert len(bytes.fromhex(rows[parent_lock.PIN_SALT_KEY])) == 16
    assert len(bytes.fromhex(rows[parent_lock.PIN_HASH_KEY])) == 32
    status = client.get("/api/parent-lock", headers={UNLOCK: body["token"]}).json()
    assert status["pin_set"] is True and status["unlocked"] is True


def test_same_pin_gets_different_salt(client, db):
    set_pin(client)
    first = settings_rows(db)[parent_lock.PIN_HASH_KEY]
    set_pin(client, "1234", current="1234")
    assert settings_rows(db)[parent_lock.PIN_HASH_KEY] != first


def test_pin_never_leaks_into_settings_endpoint(client):
    set_pin(client)
    body = client.get("/api/settings").text
    assert "parent_pin" not in body and "parent_unlock" not in body


@pytest.mark.parametrize("pin", ["123", "1234567", "12a4", "", " 1234"])
def test_pin_must_be_4_to_6_digits(client, pin):
    assert set_pin(client, pin).status_code == 422


def test_change_requires_current_pin(client):
    set_pin(client)
    assert set_pin(client, "5678").status_code == 403
    assert set_pin(client, "5678", current="0000").status_code == 403
    assert set_pin(client, "5678", current="1234").status_code == 200
    assert unlock(client, "1234").status_code == 403
    assert unlock(client, "5678").status_code == 200


def test_change_revokes_old_tokens(client):
    old = set_pin(client).json()["token"]
    new = set_pin(client, "5678", current="1234").json()["token"]
    assert client.get("/api/parent-lock", headers={UNLOCK: old}).json()["unlocked"] is False
    assert client.get("/api/parent-lock", headers={UNLOCK: new}).json()["unlocked"] is True


def test_clear_requires_current_pin_and_removes_all_state(client, db):
    set_pin(client)
    assert client.request("DELETE", "/api/parent-lock/pin", json={"current_pin": "9999"}).status_code == 403
    assert client.request("DELETE", "/api/parent-lock/pin", json={"current_pin": "1234"}).status_code == 204
    assert not any(k.startswith("parent_") for k in settings_rows(db))
    assert client.get("/api/parent-lock").json()["pin_set"] is False
    assert client.post("/api/tasks", json={"name": "x", "routine": "morning"}).status_code == 201


def test_clear_without_pin_is_conflict(client):
    assert client.request("DELETE", "/api/parent-lock/pin", json={"current_pin": "1234"}).status_code == 409


def test_unlock_without_pin_is_conflict(client):
    assert unlock(client).status_code == 409


def test_verify_correct_and_wrong_pin(client):
    set_pin(client)
    assert unlock(client, "4321").status_code == 403
    response = unlock(client)
    assert response.status_code == 200
    assert client.get("/api/parent-lock", headers={UNLOCK: response.json()["token"]}).json()["unlocked"] is True


@pytest.mark.parametrize("token", [None, "", "garbage", "9999999999.deadbeef", "abc.def"])
def test_invalid_tokens_are_locked(client, token):
    set_pin(client)
    headers = {} if token is None else {UNLOCK: token}
    assert client.get("/api/parent-lock", headers=headers).json()["unlocked"] is False
    assert client.put("/api/settings", json={"carrots_per_dollar": 3}, headers=headers).status_code == 403


def test_expired_token_is_rejected(client, db):
    set_pin(client)
    secret = settings_rows(db)[parent_lock.SECRET_KEY]
    expired_at = int(time.time()) - 1
    token = f"{expired_at}.{parent_lock._sign(secret, expired_at)}"
    assert client.get("/api/parent-lock", headers={UNLOCK: token}).json()["unlocked"] is False


def test_lock_revokes_tokens(client):
    token = set_pin(client).json()["token"]
    assert client.post("/api/parent-lock/lock", headers={UNLOCK: token}).status_code == 204
    assert client.get("/api/parent-lock", headers={UNLOCK: token}).json()["unlocked"] is False


def test_lock_requires_unlock_when_pin_set(client):
    set_pin(client)
    assert client.post("/api/parent-lock/lock").status_code == 403


def test_lockout_after_five_wrong_attempts(client, db):
    set_pin(client)
    for _ in range(4):
        assert unlock(client, "0000").status_code == 403
    response = unlock(client, "0000")
    assert response.status_code == 403
    locked = unlock(client, "1234")
    assert locked.status_code == 429
    assert int(locked.headers["Retry-After"]) > 0
    assert client.get("/api/parent-lock").json()["locked_until"] is not None
    assert set_pin(client, "5678", current="1234").status_code == 429
    assert client.request("DELETE", "/api/parent-lock/pin", json={"current_pin": "1234"}).status_code == 429
    assert parent_lock.LOCKED_UNTIL_KEY in settings_rows(db)


def test_lockout_expires(client, db):
    set_pin(client)
    for _ in range(5):
        unlock(client, "0000")
    db.get(models.Setting, parent_lock.LOCKED_UNTIL_KEY).value = str(int(time.time()) - 1)
    db.commit()
    assert unlock(client).status_code == 200


def test_success_resets_failure_count(client, db):
    set_pin(client)
    for _ in range(4):
        unlock(client, "0000")
    assert unlock(client).status_code == 200
    for _ in range(4):
        assert unlock(client, "0000").status_code == 403
    assert unlock(client).status_code == 200


def test_wrong_current_pin_on_change_counts_toward_lockout(client):
    set_pin(client)
    for _ in range(5):
        set_pin(client, "5678", current="0000")
    assert unlock(client).status_code == 429


@pytest.fixture()
def seeded(client):
    child = client.post("/api/children", json={"name": "Ada"}).json()["id"]
    task = client.post("/api/tasks", json={"name": "Brush teeth", "routine": "morning", "carrot_value": 3}).json()["id"]
    reward = client.post("/api/rewards", json={"name": "Toy", "carrot_cost": 1}).json()["id"]
    toggle = {"task_id": task, "completion_date": date.today().isoformat(), "child_id": child}
    assert client.post("/api/completions/toggle", json=toggle).json()["action"] == "created"
    return {"child": child, "task": task, "reward": reward}


@pytest.fixture()
def fake_import(monkeypatch):
    monkeypatch.setattr(product_import, "fetch_product_info", lambda url: product_import.ProductInfo(name="Kit", price=1.0, image_url=None))


def parent_requests(ids):
    t, c, r = ids["task"], ids["child"], ids["reward"]
    return [
        ("POST", "/api/tasks", {"name": "New", "routine": "morning"}),
        ("PUT", f"/api/tasks/{t}", {"name": "Renamed"}),
        ("POST", f"/api/tasks/{t}/reorder", {"direction": 1}),
        ("PUT", f"/api/tasks/{t}/assignments", {"child_ids": [c]}),
        ("POST", "/api/children", {"name": "Bo"}),
        ("PUT", f"/api/children/{c}", {"name": "Ada L"}),
        ("POST", "/api/rewards", {"name": "Book", "carrot_cost": 5}),
        ("PUT", f"/api/rewards/{r}", {"name": "Big toy"}),
        ("POST", "/api/rewards/import", {"url": "https://www.amazon.com/dp/B000TEST"}),
        ("PUT", "/api/settings", {"carrots_per_dollar": 20}),
        ("DELETE", f"/api/tasks/{t}", None),
        ("DELETE", f"/api/rewards/{r}", None),
        ("DELETE", f"/api/children/{c}", None),
    ]


def test_parent_endpoints_rejected_when_locked(client, seeded):
    set_pin(client)
    for method, path, body in parent_requests(seeded):
        response = client.request(method, path, json=body)
        assert response.status_code == 403, (method, path)
        assert response.json()["detail"] == "Parent PIN required"


def test_redemption_resolution_rejected_when_locked(client, seeded):
    request_id = client.post(
        "/api/redemptions", json={"child_id": seeded["child"], "reward_id": seeded["reward"]}
    ).json()["id"]
    set_pin(client)
    assert client.post(f"/api/redemptions/{request_id}/approve").status_code == 403
    assert client.post(f"/api/redemptions/{request_id}/deny").status_code == 403
    token = unlock(client).json()["token"]
    assert client.post(f"/api/redemptions/{request_id}/approve", headers={UNLOCK: token}).status_code == 200


def test_parent_endpoints_allowed_when_unlocked(client, seeded, fake_import):
    token = set_pin(client).json()["token"]
    for method, path, body in parent_requests(seeded):
        response = client.request(method, path, json=body, headers={UNLOCK: token})
        assert response.status_code < 400, (method, path, response.text)


def test_parent_endpoints_open_without_pin(client, seeded, fake_import):
    for method, path, body in parent_requests(seeded):
        assert client.request(method, path, json=body).status_code < 400, (method, path)


def test_kid_endpoints_work_while_locked(client, seeded):
    set_pin(client)
    c, t, r = seeded["child"], seeded["task"], seeded["reward"]
    for path in [
        "/api/tasks?routine=morning",
        f"/api/completions?child_id={c}",
        f"/api/summary?child_id={c}",
        f"/api/streaks?child_id={c}",
        f"/api/achievements?child_id={c}",
        f"/api/children/{c}/balance",
        "/api/children",
        "/api/rewards?active_only=true",
        f"/api/goals?child_id={c}",
        f"/api/redemptions?child_id={c}",
        "/api/settings",
    ]:
        assert client.get(path).status_code == 200, path
    toggle = {"task_id": t, "completion_date": date.today().isoformat(), "child_id": c}
    assert client.post("/api/completions/toggle", json=toggle).status_code == 200
    assert client.post("/api/completions/toggle", json=toggle).status_code == 200
    assert client.post("/api/redemptions", json={"child_id": c, "reward_id": r}).status_code == 201
    goal = client.post("/api/goals", json={"child_id": c, "name": "Bike", "target_dollars": 5})
    assert goal.status_code == 201
    assert client.post(f"/api/goals/{goal.json()['id']}/complete").status_code == 200


KID_WRITES = {
    ("POST", "/api/completions/toggle"),
    ("POST", "/api/redemptions"),
    ("POST", "/api/goals"),
    ("PUT", "/api/goals/{goal_id}"),
    ("DELETE", "/api/goals/{goal_id}"),
    ("POST", "/api/goals/{goal_id}/complete"),
    ("POST", "/api/push/subscribe"),
    ("DELETE", "/api/push/subscribe"),
    ("POST", "/api/parent-lock/unlock"),
    ("PUT", "/api/parent-lock/pin"),
    ("DELETE", "/api/parent-lock/pin"),
}


def test_every_unlisted_write_route_is_parent_only():
    api_routes = [
        route
        for included in app.routes if hasattr(included, "original_router")
        for route in included.original_router.routes if isinstance(route, APIRoute)
    ]
    assert len(api_routes) > 30
    unprotected = {
        (method, "/api" + route.path)
        for route in api_routes
        if not any(d.call is parent_lock.require_parent_unlock for d in route.dependant.dependencies)
        for method in route.methods - {"GET", "HEAD"}
    }
    assert unprotected == KID_WRITES
