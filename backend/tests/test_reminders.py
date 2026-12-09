from __future__ import annotations

import json
from datetime import date, datetime, timedelta

import pytest
from requests import ConnectionError, Timeout

from tests.push_helpers import AUTH, KEY, push_key

from app import crud, reminders, schemas
from app.config import settings as app_settings


@pytest.fixture()
def vapid_configured(monkeypatch):
    """Configure VAPID keys for the duration of a test."""
    monkeypatch.setattr(app_settings, "vapid_public_key", "test-public-key")
    monkeypatch.setattr(app_settings, "vapid_private_key", "test-private-key")


class TestReminderSettingsAPI:
    def test_setting_a_reminder_time_persists_it(self, client):
        res = client.put("/api/settings", json={"morning_reminder_time": "07:00"})
        assert res.status_code == 200
        assert res.json()["morning_reminder_time"] == "07:00"
        assert client.get("/api/settings").json()["morning_reminder_time"] == "07:00"

    def test_morning_and_evening_are_independent(self, client):
        client.put("/api/settings", json={"morning_reminder_time": "07:00", "evening_reminder_time": "19:30"})
        body = client.get("/api/settings").json()
        assert body["morning_reminder_time"] == "07:00"
        assert body["evening_reminder_time"] == "19:30"

    def test_unset_reminder_times_default_to_none(self, client):
        body = client.get("/api/settings").json()
        assert body["morning_reminder_time"] is None
        assert body["evening_reminder_time"] is None

    def test_clearing_a_reminder_time_persists_the_clear(self, client):
        client.put("/api/settings", json={"morning_reminder_time": "07:00"})
        res = client.put("/api/settings", json={"morning_reminder_time": None})
        assert res.status_code == 200
        assert res.json()["morning_reminder_time"] is None
        assert client.get("/api/settings").json()["morning_reminder_time"] is None

    @pytest.mark.parametrize("bad", ["7:00", "25:00", "07:60", "7am", "", "07:00:00"])
    def test_rejects_malformed_reminder_time(self, client, bad):
        assert client.put("/api/settings", json={"morning_reminder_time": bad}).status_code == 422

    def test_escalation_minutes_default_to_fifteen(self, client):
        body = client.get("/api/settings").json()
        assert body["morning_escalation_minutes"] == 15
        assert body["evening_escalation_minutes"] == 15

    def test_escalation_minutes_persist_per_routine(self, client):
        res = client.put("/api/settings", json={"morning_escalation_minutes": 20, "evening_escalation_minutes": 5})
        assert res.status_code == 200
        body = client.get("/api/settings").json()
        assert body["morning_escalation_minutes"] == 20
        assert body["evening_escalation_minutes"] == 5

    def test_escalation_minutes_can_be_set_to_zero_to_disable(self, client):
        res = client.put("/api/settings", json={"morning_escalation_minutes": 0})
        assert res.status_code == 200
        assert res.json()["morning_escalation_minutes"] == 0

    def test_rejects_explicit_null_escalation_minutes(self, client):
        assert client.put("/api/settings", json={"morning_escalation_minutes": None}).status_code == 422

    def test_rejects_negative_escalation_minutes(self, client):
        assert client.put("/api/settings", json={"morning_escalation_minutes": -1}).status_code == 422


class TestSchedulerIntegration:
    def test_setting_a_reminder_time_schedules_a_job(self, client):
        client.put("/api/settings", json={"morning_reminder_time": "07:30"})
        job = reminders.get_scheduled_job("morning")
        assert job is not None
        assert str(job.trigger) == "cron[hour='7', minute='30']"

    def test_leaving_a_reminder_unset_schedules_nothing(self, client):
        assert reminders.get_scheduled_job("morning") is None
        assert reminders.get_scheduled_job("evening") is None

    def test_clearing_a_reminder_time_removes_its_job(self, client):
        client.put("/api/settings", json={"morning_reminder_time": "07:30"})
        assert reminders.get_scheduled_job("morning") is not None
        client.put("/api/settings", json={"morning_reminder_time": None})
        assert reminders.get_scheduled_job("morning") is None

    def test_morning_and_evening_jobs_are_independent(self, client):
        client.put("/api/settings", json={"morning_reminder_time": "07:00", "evening_reminder_time": "19:00"})
        client.put("/api/settings", json={"morning_reminder_time": None})
        assert reminders.get_scheduled_job("morning") is None
        assert reminders.get_scheduled_job("evening") is not None

    def test_changing_an_existing_reminder_reschedules_without_restart(self, client):
        client.put("/api/settings", json={"morning_reminder_time": "07:00"})
        client.put("/api/settings", json={"morning_reminder_time": "08:15"})
        job = reminders.get_scheduled_job("morning")
        assert str(job.trigger) == "cron[hour='8', minute='15']"

    def test_startup_schedules_jobs_from_persisted_settings(self, client, db):
        # Persist directly (bypassing the API, whose handler would also reschedule)
        # to prove start_scheduler() itself reads settings and schedules jobs at boot.
        crud.update_settings(db, schemas.SettingsUpdate(morning_reminder_time="06:45"))
        reminders.start_scheduler()
        job = reminders.get_scheduled_job("morning")
        assert job is not None
        assert str(job.trigger) == "cron[hour='6', minute='45']"


class TestSendReminderPush:
    def test_skips_sending_without_vapid_keys_configured(self, client, monkeypatch):
        called = []
        monkeypatch.setattr(reminders, "webpush", lambda **kwargs: called.append(kwargs))
        reminders.send_reminder_push("morning")
        assert called == []

    def test_sends_to_every_stored_subscription_with_the_right_payload(self, client, db, vapid_configured, monkeypatch):
        calls = []
        monkeypatch.setattr(reminders, "webpush", lambda **kwargs: calls.append(kwargs))
        crud.upsert_push_subscription(
            db,
            schemas.PushSubscriptionCreate(
                endpoint="https://fcm.googleapis.com:443/a",
                keys=schemas.PushSubscriptionKeys(p256dh=KEY, auth=AUTH),
            ),
        )
        crud.upsert_push_subscription(
            db,
            schemas.PushSubscriptionCreate(
                endpoint="https://fcm.googleapis.com/b",
                keys=schemas.PushSubscriptionKeys(p256dh=KEY, auth=AUTH),
            ),
        )

        reminders.send_reminder_push("evening")

        assert len(calls) == 2
        endpoints = {call["subscription_info"]["endpoint"] for call in calls}
        assert endpoints == {"https://fcm.googleapis.com:443/a", "https://fcm.googleapis.com/b"}
        for call in calls:
            assert call["vapid_private_key"] == "test-private-key"
            payload = json.loads(call["data"])
            assert payload["routine"] == "evening"
            assert "evening" in payload["body"]
        a_call = next(c for c in calls if c["subscription_info"]["endpoint"] == "https://fcm.googleapis.com:443/a")
        assert a_call["vapid_claims"]["aud"] == "https://fcm.googleapis.com"
        assert a_call["subscription_info"]["keys"] == {"p256dh": KEY, "auth": AUTH}

    def test_a_failed_send_does_not_stop_the_others(self, client, db, vapid_configured, monkeypatch, caplog):
        from pywebpush import WebPushException

        calls = []

        def fake_webpush(**kwargs):
            endpoint = kwargs["subscription_info"]["endpoint"]
            calls.append(endpoint)
            if len(calls) == 1:
                raise WebPushException(f"private failure for {endpoint}")

        # Alembic migration tests may have disabled this logger.
        monkeypatch.setattr(reminders.logger, "disabled", False)
        monkeypatch.setattr(reminders, "webpush", fake_webpush)
        crud.upsert_push_subscription(
            db,
            schemas.PushSubscriptionCreate(
                endpoint="https://fcm.googleapis.com/fails",
                keys=schemas.PushSubscriptionKeys(p256dh=KEY, auth=AUTH),
            ),
        )
        crud.upsert_push_subscription(
            db,
            schemas.PushSubscriptionCreate(
                endpoint="https://fcm.googleapis.com/ok",
                keys=schemas.PushSubscriptionKeys(p256dh=KEY, auth=AUTH),
            ),
        )

        reminders.send_reminder_push("morning")

        assert sorted(calls) == ["https://fcm.googleapis.com/fails", "https://fcm.googleapis.com/ok"]
        failed = next(s for s in crud.get_push_subscriptions(db) if s.endpoint == calls[0])
        [record] = [record for record in caplog.records if record.name == reminders.__name__]
        assert f"subscription {failed.id} (WebPushException)" in record.getMessage()
        assert calls[0] not in caplog.text
        assert "private failure" not in caplog.text
        assert record.exc_info is None


class TestEscalation:
    def test_sending_a_reminder_schedules_the_escalation_follow_up(self, client, db):
        before = datetime.now()
        reminders.send_reminder_push("morning")
        [job] = reminders.get_scheduled_escalation_jobs("morning")
        delta = job.trigger.run_date.replace(tzinfo=None) - before
        assert timedelta(minutes=14) < delta <= timedelta(minutes=15, seconds=5)

    def test_morning_and_evening_escalations_are_independent(self, client, db):
        reminders.send_reminder_push("morning")
        assert len(reminders.get_scheduled_escalation_jobs("morning")) == 1
        assert len(reminders.get_scheduled_escalation_jobs("evening")) == 0

    def test_a_disabled_escalation_window_schedules_nothing(self, client, db):
        client.put("/api/settings", json={"morning_escalation_minutes": 0})
        reminders.send_reminder_push("morning")
        assert len(reminders.get_scheduled_escalation_jobs("morning")) == 0

    def test_a_custom_escalation_window_is_honored(self, client, db):
        client.put("/api/settings", json={"evening_escalation_minutes": 30})
        before = datetime.now()
        reminders.send_reminder_push("evening")
        [job] = reminders.get_scheduled_escalation_jobs("evening")
        delta = job.trigger.run_date.replace(tzinfo=None) - before
        assert timedelta(minutes=29) < delta <= timedelta(minutes=30, seconds=5)

    def test_escalation_sends_when_no_task_has_been_completed_today(
        self, client, db, vapid_configured, monkeypatch, morning_task
    ):
        crud.upsert_push_subscription(
            db,
            schemas.PushSubscriptionCreate(
                endpoint="https://fcm.googleapis.com/escalation",
                keys=schemas.PushSubscriptionKeys(p256dh=KEY, auth=AUTH),
            ),
        )
        calls = []
        monkeypatch.setattr(reminders, "webpush", lambda **kwargs: calls.append(kwargs))

        reminders.send_escalation_if_needed("morning")

        assert len(calls) == 1
        payload = json.loads(calls[0]["data"])
        assert payload["body"] == "Still time to earn your carrots!"
        assert payload["routine"] == "morning"

    @pytest.mark.parametrize("archived", [False, True])
    def test_escalation_does_not_send_once_a_task_is_completed(
        self, client, db, vapid_configured, monkeypatch, morning_task, archived
    ):
        crud.upsert_push_subscription(
            db,
            schemas.PushSubscriptionCreate(
                endpoint="https://fcm.googleapis.com/escalation",
                keys=schemas.PushSubscriptionKeys(p256dh=KEY, auth=AUTH),
            ),
        )
        crud.toggle_completion(db, task_id=morning_task.id, completion_date=date.today())
        if archived:
            crud.update_task(db, morning_task.id, schemas.TaskUpdate(is_active=False))
        calls = []
        monkeypatch.setattr(reminders, "webpush", lambda **kwargs: calls.append(kwargs))

        reminders.send_escalation_if_needed("morning")

        assert calls == []

    def test_escalation_ignores_completions_from_the_other_routine(
        self, client, db, vapid_configured, monkeypatch, morning_task, evening_task
    ):
        crud.upsert_push_subscription(
            db,
            schemas.PushSubscriptionCreate(
                endpoint="https://fcm.googleapis.com/escalation",
                keys=schemas.PushSubscriptionKeys(p256dh=KEY, auth=AUTH),
            ),
        )
        crud.toggle_completion(db, task_id=evening_task.id, completion_date=date.today())
        calls = []
        monkeypatch.setattr(reminders, "webpush", lambda **kwargs: calls.append(kwargs))

        reminders.send_escalation_if_needed("morning")

        assert len(calls) == 1

    def test_escalation_skips_sending_without_vapid_keys_configured(self, client, db, monkeypatch, morning_task):
        crud.upsert_push_subscription(
            db,
            schemas.PushSubscriptionCreate(
                endpoint="https://fcm.googleapis.com/escalation",
                keys=schemas.PushSubscriptionKeys(p256dh=KEY, auth=AUTH),
            ),
        )
        called = []
        monkeypatch.setattr(reminders, "webpush", lambda **kwargs: called.append(kwargs))

        reminders.send_escalation_if_needed("morning")

        assert called == []

    def test_changing_the_escalation_window_cancels_a_pending_job(self, client, db):
        reminders.send_reminder_push("morning")
        assert len(reminders.get_scheduled_escalation_jobs("morning")) == 1
        client.put("/api/settings", json={"morning_escalation_minutes": 45})
        assert len(reminders.get_scheduled_escalation_jobs("morning")) == 0

    def test_clearing_the_escalation_window_cancels_a_pending_job(self, client, db):
        reminders.send_reminder_push("evening")
        assert len(reminders.get_scheduled_escalation_jobs("evening")) == 1
        client.put("/api/settings", json={"evening_escalation_minutes": 0})
        assert len(reminders.get_scheduled_escalation_jobs("evening")) == 0

    def test_changing_the_reminder_time_cancels_a_stale_escalation_job(self, client, db):
        client.put("/api/settings", json={"morning_reminder_time": "07:00"})
        reminders.send_reminder_push("morning")
        assert len(reminders.get_scheduled_escalation_jobs("morning")) == 1
        client.put("/api/settings", json={"morning_reminder_time": "08:00"})
        assert len(reminders.get_scheduled_escalation_jobs("morning")) == 0

    def test_clearing_the_reminder_time_cancels_a_stale_escalation_job(self, client, db):
        client.put("/api/settings", json={"evening_reminder_time": "19:00"})
        reminders.send_reminder_push("evening")
        assert len(reminders.get_scheduled_escalation_jobs("evening")) == 1
        client.put("/api/settings", json={"evening_reminder_time": None})
        assert len(reminders.get_scheduled_escalation_jobs("evening")) == 0

    def test_overlapping_reminders_keep_both_pending_escalations(self, client):
        assert client.put("/api/settings", json={"morning_escalation_minutes": 1500}).status_code == 200
        reminders.send_reminder_push("morning")
        [first] = reminders.get_scheduled_escalation_jobs("morning")

        reminders.send_reminder_push("morning")

        jobs = reminders.get_scheduled_escalation_jobs("morning")
        assert len(jobs) == 2
        assert first.id in {job.id for job in jobs}

    def test_rescheduling_continues_if_one_pending_escalation_has_disappeared(self, client, monkeypatch):
        client.put("/api/settings", json={"morning_reminder_time": "07:00"})
        reminders.send_reminder_push("morning")
        [first] = reminders.get_scheduled_escalation_jobs("morning")
        reminders.send_reminder_push("morning")
        reminders.send_reminder_push("evening")
        scheduler = reminders._scheduler
        remove_job = scheduler.remove_job

        def remove_after_one_shot_fires(job_id):
            if job_id == first.id:
                remove_job(job_id)  # Simulate APScheduler removing the one-shot first.
            remove_job(job_id)

        monkeypatch.setattr(scheduler, "remove_job", remove_after_one_shot_fires)
        assert client.put("/api/settings", json={"morning_reminder_time": "08:00"}).status_code == 200

        assert reminders.get_scheduled_escalation_jobs("morning") == []
        assert len(reminders.get_scheduled_escalation_jobs("evening")) == 1
        assert str(reminders.get_scheduled_job("morning").trigger) == "cron[hour='8', minute='0']"

    def test_unrelated_settings_changes_do_not_disturb_a_pending_escalation(self, client, db):
        reminders.send_reminder_push("morning")
        client.put("/api/settings", json={"carrots_per_dollar": 20})
        assert len(reminders.get_scheduled_escalation_jobs("morning")) == 1


@pytest.mark.parametrize("error", [Timeout("timeout"), ConnectionError("reset"), ValueError("bad encoding")])
def test_transport_errors_do_not_retry_or_stop_later_sends(client, db, vapid_configured, monkeypatch, error):
    calls = []
    for suffix in ("first", "bad", "last"):
        crud.upsert_push_subscription(db, schemas.PushSubscriptionCreate(
            endpoint=f"https://fcm.googleapis.com/{suffix}", keys={"p256dh": KEY, "auth": AUTH},
        ))

    def send(**kwargs):
        calls.append(kwargs["subscription_info"]["endpoint"])
        assert kwargs["timeout"] == 10
        assert kwargs["requests_session"].trust_env is False
        if len(calls) == 2:
            raise error

    monkeypatch.setattr(reminders, "webpush", send)
    reminders.send_reminder_push("morning")
    assert sorted(url.rsplit("/", 1)[1] for url in calls) == ["bad", "first", "last"]


def test_malformed_legacy_subscription_is_skipped(client, db, vapid_configured, monkeypatch):
    from app.models import PushSubscription
    db.add(PushSubscription(endpoint="https://fcm.googleapis.com/bad", p256dh="!", auth="!"))
    db.commit()
    crud.upsert_push_subscription(db, schemas.PushSubscriptionCreate(
        endpoint="https://fcm.googleapis.com/ok", keys={"p256dh": KEY, "auth": AUTH},
    ))
    calls = []
    monkeypatch.setattr(reminders, "webpush", lambda **kw: calls.append(kw))
    reminders.send_reminder_push("morning")
    assert len(calls) == 1
    assert calls[0]["subscription_info"]["endpoint"].endswith("/ok")


def test_settings_commit_and_reschedule_are_serialized(tmp_path, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event, Lock
    from sqlalchemy import create_engine
    from sqlalchemy.orm import Session
    from app.database import Base
    from app.routers import settings as router

    engine = create_engine(f"sqlite:///{tmp_path / 'settings.db'}")
    Base.metadata.create_all(engine)
    scheduling = Event()
    release = Event()
    contended = Event()
    scheduled = []
    lock = Lock()

    class ObservedLock:
        def __enter__(self):
            if not lock.acquire(blocking=False):
                contended.set()
                assert lock.acquire(timeout=5)

        def __exit__(self, *exc):
            lock.release()

    def schedule(routine, value):
        if value == "07:00":
            scheduling.set()
            assert release.wait(timeout=5)
        scheduled.append(value)

    def request(value):
        with Session(engine) as session:
            router.update_settings(schemas.SettingsUpdate(morning_reminder_time=value), session)

    monkeypatch.setattr(router, "_settings_lock", ObservedLock())
    monkeypatch.setattr(router, "reschedule_reminder", schedule)
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(request, "07:00")
            assert scheduling.wait(timeout=5)
            second = pool.submit(request, "08:00")
            try:
                assert contended.wait(timeout=5)
            finally:
                release.set()
            first.result(timeout=5)
            second.result(timeout=5)
        assert scheduled == ["07:00", "08:00"]
        with Session(engine) as session:
            assert crud.get_settings(session).morning_reminder_time == "08:00"
    finally:
        release.set()
        engine.dispose()
