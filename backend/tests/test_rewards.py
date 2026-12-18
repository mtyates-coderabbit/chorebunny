from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app import crud, product_import, schemas


def _child_with_balance(db, carrots: int):
    child = crud.create_child(db, schemas.ChildCreate(name="Alice"))
    balance = crud.get_or_create_balance(db, child.id)
    balance.current_balance = carrots
    balance.lifetime_earned = carrots
    db.commit()
    return child


def _reward(client, name="Ice cream", cost=50, **extra):
    return client.post("/api/rewards", json={"name": name, "carrot_cost": cost, **extra}).json()


class TestRewardsAPI:
    def test_create_update_deactivate_delete(self, client):
        reward = _reward(client)
        assert reward["is_active"] is True
        res = client.put(f"/api/rewards/{reward['id']}", json={"carrot_cost": 40, "is_active": False})
        assert res.json()["carrot_cost"] == 40
        assert res.json()["is_active"] is False
        assert client.delete(f"/api/rewards/{reward['id']}").status_code == 204
        assert client.delete(f"/api/rewards/{reward['id']}").status_code == 404

    @pytest.mark.parametrize("cost", [0, -5])
    def test_create_rejects_non_positive_cost(self, client, cost):
        assert client.post("/api/rewards", json={"name": "x", "carrot_cost": cost}).status_code == 422

    @pytest.mark.parametrize("name", ["", "   "])
    def test_create_and_update_reject_blank_name(self, client, name):
        assert client.post("/api/rewards", json={"name": name, "carrot_cost": 5}).status_code == 422
        reward = _reward(client)
        assert client.put(f"/api/rewards/{reward['id']}", json={"name": name}).status_code == 422

    def test_create_rejects_missing_cost(self, client):
        assert client.post("/api/rewards", json={"name": "x"}).status_code == 422

    @pytest.mark.parametrize("body", [{"carrot_cost": 0}, {"carrot_cost": None}, {"name": None}])
    def test_update_rejects_invalid_values(self, client, body):
        reward = _reward(client)
        assert client.put(f"/api/rewards/{reward['id']}", json=body).status_code == 422

    def test_update_missing_reward_404(self, client):
        assert client.put("/api/rewards/999", json={"name": "x"}).status_code == 404

    def test_update_can_replace_keep_or_clear_reward_image(self, client: TestClient) -> None:
        reward = _reward(client, image_url="https://images.example.com/original.jpg")
        path = f"/api/rewards/{reward['id']}"
        replacement = "https://images.example.com/replacement.jpg"

        for patch, expected_image in [
            ({"image_url": replacement}, replacement),
            ({"name": "Updated reward"}, replacement),
            ({"image_url": None}, None),
        ]:
            response = client.put(path, json=patch)
            assert response.status_code == 200
            assert response.json()["image_url"] == expected_image
            assert client.get("/api/rewards").json()[0]["image_url"] == expected_image

    def test_active_only_hides_inactive(self, client):
        _reward(client, "Active", 10)
        _reward(client, "Hidden", 5, is_active=False)
        assert [r["name"] for r in client.get("/api/rewards").json()] == ["Hidden", "Active"]
        assert [r["name"] for r in client.get("/api/rewards?active_only=true").json()] == ["Active"]


class TestRedemptionFlow:
    def test_request_does_not_deduct(self, client, db):
        child = _child_with_balance(db, 60)
        reward = _reward(client)
        res = client.post("/api/redemptions", json={"child_id": child.id, "reward_id": reward["id"]})
        assert res.status_code == 201
        assert res.json()["status"] == "pending"
        assert client.get(f"/api/children/{child.id}/balance").json()["current_balance"] == 60

    def test_request_over_balance_rejected(self, client, db):
        child = _child_with_balance(db, 49)
        reward = _reward(client)
        res = client.post("/api/redemptions", json={"child_id": child.id, "reward_id": reward["id"]})
        assert res.status_code == 409
        assert client.get("/api/redemptions").json() == []

    def test_request_exact_balance_allowed(self, client, db):
        child = _child_with_balance(db, 50)
        reward = _reward(client)
        res = client.post("/api/redemptions", json={"child_id": child.id, "reward_id": reward["id"]})
        assert res.status_code == 201

    def test_duplicate_pending_request_rejected_until_resolved(self, client, db):
        child = _child_with_balance(db, 200)
        reward = _reward(client)
        body = {"child_id": child.id, "reward_id": reward["id"]}
        first = client.post("/api/redemptions", json=body).json()
        assert client.post("/api/redemptions", json=body).status_code == 409
        client.post(f"/api/redemptions/{first['id']}/deny")
        assert client.post("/api/redemptions", json=body).status_code == 201

    def test_request_inactive_reward_rejected(self, client, db):
        child = _child_with_balance(db, 100)
        reward = _reward(client, is_active=False)
        res = client.post("/api/redemptions", json={"child_id": child.id, "reward_id": reward["id"]})
        assert res.status_code == 409

    def test_request_missing_child_or_reward_404(self, client, db):
        child = _child_with_balance(db, 100)
        reward = _reward(client)
        assert client.post("/api/redemptions", json={"child_id": 999, "reward_id": reward["id"]}).status_code == 404
        assert client.post("/api/redemptions", json={"child_id": child.id, "reward_id": 999}).status_code == 404

    def test_approve_deducts_and_records_redeemed(self, client, db):
        child = _child_with_balance(db, 60)
        reward = _reward(client)
        req = client.post("/api/redemptions", json={"child_id": child.id, "reward_id": reward["id"]}).json()
        res = client.post(f"/api/redemptions/{req['id']}/approve")
        assert res.status_code == 200
        assert res.json()["status"] == "approved"
        assert res.json()["resolved_at"] is not None
        balance = client.get(f"/api/children/{child.id}/balance").json()
        assert balance["current_balance"] == 10
        assert balance["lifetime_redeemed"] == 50

    def test_approve_fails_when_balance_dropped(self, client, db):
        child = _child_with_balance(db, 50)
        reward = _reward(client)
        req = client.post("/api/redemptions", json={"child_id": child.id, "reward_id": reward["id"]}).json()
        crud.get_or_create_balance(db, child.id).current_balance = 10
        db.commit()
        assert client.post(f"/api/redemptions/{req['id']}/approve").status_code == 409
        assert client.get("/api/redemptions?status=pending").json()[0]["id"] == req["id"]

    def test_deny_does_not_deduct(self, client, db):
        child = _child_with_balance(db, 60)
        reward = _reward(client)
        req = client.post("/api/redemptions", json={"child_id": child.id, "reward_id": reward["id"]}).json()
        res = client.post(f"/api/redemptions/{req['id']}/deny")
        assert res.json()["status"] == "denied"
        assert client.get(f"/api/children/{child.id}/balance").json()["current_balance"] == 60

    def test_resolved_request_cannot_be_resolved_again(self, client, db):
        child = _child_with_balance(db, 200)
        reward = _reward(client)
        req = client.post("/api/redemptions", json={"child_id": child.id, "reward_id": reward["id"]}).json()
        client.post(f"/api/redemptions/{req['id']}/approve")
        assert client.post(f"/api/redemptions/{req['id']}/approve").status_code == 409
        assert client.post(f"/api/redemptions/{req['id']}/deny").status_code == 409
        assert client.get(f"/api/children/{child.id}/balance").json()["current_balance"] == 150

    def test_resolve_missing_request_404(self, client):
        assert client.post("/api/redemptions/999/approve").status_code == 404
        assert client.post("/api/redemptions/999/deny").status_code == 404

    def test_list_filters_by_child_and_status(self, client, db):
        alice = _child_with_balance(db, 100)
        bob = crud.create_child(db, schemas.ChildCreate(name="Bob"))
        crud.get_or_create_balance(db, bob.id).current_balance = 100
        db.commit()
        reward = _reward(client)
        a = client.post("/api/redemptions", json={"child_id": alice.id, "reward_id": reward["id"]}).json()
        client.post("/api/redemptions", json={"child_id": bob.id, "reward_id": reward["id"]})
        client.post(f"/api/redemptions/{a['id']}/deny")
        assert len(client.get("/api/redemptions").json()) == 2
        assert len(client.get(f"/api/redemptions?child_id={bob.id}").json()) == 1
        assert [r["id"] for r in client.get("/api/redemptions?status=denied").json()] == [a["id"]]
        assert client.get("/api/redemptions?status=bogus").status_code == 422

    def test_deleting_reward_preserves_history(self, client, db):
        child = _child_with_balance(db, 100)
        reward = _reward(client)
        req = client.post("/api/redemptions", json={"child_id": child.id, "reward_id": reward["id"]}).json()
        assert client.delete(f"/api/rewards/{reward['id']}").status_code == 204
        history = client.get(f"/api/redemptions?child_id={child.id}").json()
        assert history[0]["reward_id"] is None
        assert history[0]["reward_name"] == "Ice cream"
        assert client.post(f"/api/redemptions/{req['id']}/approve").json()["status"] == "approved"
        assert client.get(f"/api/children/{child.id}/balance").json()["current_balance"] == 50

    def test_editing_reward_does_not_change_pending_cost(self, client, db):
        child = _child_with_balance(db, 100)
        reward = _reward(client)
        req = client.post("/api/redemptions", json={"child_id": child.id, "reward_id": reward["id"]}).json()
        client.put(f"/api/rewards/{reward['id']}", json={"carrot_cost": 90})
        client.post(f"/api/redemptions/{req['id']}/approve")
        assert client.get(f"/api/children/{child.id}/balance").json()["current_balance"] == 50

    def test_create_and_fetch_reward_with_image_url(self, client):
        reward = _reward(client, image_url="https://images.example.com/lego.jpg")
        assert reward["image_url"] == "https://images.example.com/lego.jpg"
        assert client.get("/api/rewards").json()[0]["image_url"] == "https://images.example.com/lego.jpg"

    def test_reward_image_url_defaults_to_none(self, client):
        reward = _reward(client)
        assert reward["image_url"] is None


class TestRewardImportAPI:
    def _mock_fetch(self, monkeypatch, product=None, error=None):
        def fake_fetch(url: str) -> product_import.ProductInfo:
            if error is not None:
                raise error
            return product

        monkeypatch.setattr(product_import, "fetch_product_info", fake_fetch)

    def test_import_prefills_name_image_and_rounds_cost(self, client, monkeypatch):
        self._mock_fetch(
            monkeypatch,
            product=product_import.ProductInfo(
                name="Lego Set", price=19.99, image_url="https://images.example.com/lego.jpg"
            ),
        )
        res = client.post("/api/rewards/import", json={"url": "https://www.amazon.com/dp/B000TEST"})
        assert res.status_code == 200
        body = res.json()
        assert body["name"] == "Lego Set"
        assert body["price"] == 19.99
        assert body["image_url"] == "https://images.example.com/lego.jpg"
        # default carrots_per_dollar is 15: 19.99 * 15 = 299.85, rounds to 300
        assert body["suggested_carrot_cost"] == 300

    def test_import_rounds_cost_at_custom_conversion_rate(self, client, monkeypatch):
        client.put("/api/settings", json={"carrots_per_dollar": 10})
        self._mock_fetch(
            monkeypatch, product=product_import.ProductInfo(name="Widget", price=5.0, image_url=None)
        )
        res = client.post("/api/rewards/import", json={"url": "https://www.amazon.com/dp/B000TEST"})
        assert res.json()["suggested_carrot_cost"] == 50
        assert res.json()["image_url"] is None

    def test_import_rejects_malformed_url(self, client):
        assert client.post("/api/rewards/import", json={"url": "not-a-url"}).status_code == 422

    def test_import_rejects_missing_url(self, client):
        assert client.post("/api/rewards/import", json={}).status_code == 422

    def test_import_surfaces_fetch_failure_as_422(self, client, monkeypatch):
        self._mock_fetch(
            monkeypatch,
            error=product_import.ProductImportError(
                "Couldn't fetch that product page. Check the link and try again."
            ),
        )
        res = client.post("/api/rewards/import", json={"url": "https://www.amazon.com/dp/B000TEST"})
        assert res.status_code == 422
        assert "Couldn't fetch that product page" in res.json()["detail"]

    def test_import_surfaces_timeout_as_422(self, client, monkeypatch):
        self._mock_fetch(
            monkeypatch,
            error=product_import.ProductImportError("Timed out fetching that product page. Try again in a moment."),
        )
        res = client.post("/api/rewards/import", json={"url": "https://www.amazon.com/dp/B000TEST"})
        assert res.status_code == 422
        assert "Timed out" in res.json()["detail"]

    def test_import_surfaces_missing_meta_tags_as_422(self, client, monkeypatch):
        self._mock_fetch(
            monkeypatch,
            error=product_import.ProductImportError(
                "Couldn't find a product name and price on that page. Try a different product link."
            ),
        )
        res = client.post("/api/rewards/import", json={"url": "https://www.amazon.com/dp/B000TEST"})
        assert res.status_code == 422
        assert "Couldn't find a product name and price" in res.json()["detail"]

    def test_import_does_not_create_a_reward(self, client, monkeypatch):
        self._mock_fetch(
            monkeypatch, product=product_import.ProductInfo(name="Lego Set", price=19.99, image_url=None)
        )
        client.post("/api/rewards/import", json={"url": "https://www.amazon.com/dp/B000TEST"})
        assert client.get("/api/rewards").json() == []
