"""Background scheduling and delivery of routine-reminder and escalation push notifications."""

from __future__ import annotations

import json
import logging
from datetime import date, datetime, timedelta
from urllib.parse import urlsplit
from uuid import uuid4

from apscheduler.jobstores.base import JobLookupError
from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.date import DateTrigger
from requests import RequestException
from pywebpush import WebPushException, webpush

from app import crud, database, schemas
from app.push_transport import PushSession
from app.config import settings

logger = logging.getLogger(__name__)

ROUTINES = ("morning", "evening")

_scheduler: BackgroundScheduler | None = None


def _job_id(routine: str) -> str:
    """Return the APScheduler job id used for a routine's reminder."""
    return f"reminder_{routine}"


def _escalation_job_prefix(routine: str) -> str:
    """Return the shared prefix for a routine's one-off escalation jobs."""
    return f"escalation_{routine}_"


def _send_push(routine: str, body: str) -> None:
    """Send a push with the given body to every stored subscription; no-op (logged) if VAPID keys aren't configured."""
    if not settings.vapid_public_key or not settings.vapid_private_key:
        logger.info("Skipping %s push: VAPID keys are not configured", routine)
        return

    db = database.SessionLocal()
    try:
        subscriptions = crud.get_push_subscriptions(db)
    finally:
        db.close()

    payload = json.dumps({
        "title": "ChoreBunny",
        "body": body,
        "routine": routine,
    })
    for subscription in subscriptions:
        try:
            schemas.PushSubscriptionCreate(
                endpoint=subscription.endpoint,
                keys={"p256dh": subscription.p256dh, "auth": subscription.auth},
            )
            with PushSession() as session:
                webpush(
                    subscription_info={
                        "endpoint": subscription.endpoint,
                        "keys": {"p256dh": subscription.p256dh, "auth": subscription.auth},
                    },
                    data=payload,
                    timeout=10,
                    requests_session=session,
                    vapid_private_key=settings.vapid_private_key,
                    vapid_claims={
                        "sub": "mailto:admin@chorebunny.app",
                        "aud": f"https://{urlsplit(subscription.endpoint).hostname}",
                    },
                )
        except (WebPushException, RequestException, ValueError) as exc:
            logger.warning(
                "Failed to send %s push to subscription %s (%s)",
                routine, subscription.id, type(exc).__name__,
            )


def send_reminder_push(routine: str) -> None:
    """Push a routine-start notification to every stored subscription, then schedule the routine's escalation follow-up."""
    _send_push(routine, f"Time for the {routine} routine!")
    db = database.SessionLocal()
    try:
        escalation_minutes = getattr(crud.get_settings(db), f"{routine}_escalation_minutes")
    finally:
        db.close()
    _schedule_escalation(routine, escalation_minutes)


def send_escalation_if_needed(routine: str) -> None:
    """Send the 'still time to earn your carrots' nudge for routine unless a task has already been completed today."""
    db = database.SessionLocal()
    try:
        already_completed = crud.has_completions_for_routine(db, routine, date.today())
    finally:
        db.close()
    if already_completed:
        return
    _send_push(routine, "Still time to earn your carrots!")


def get_scheduled_job(routine: str):
    """Return the APScheduler job currently scheduled for routine, or None if unscheduled or the scheduler isn't running."""
    if _scheduler is None:
        return None
    return _scheduler.get_job(_job_id(routine))


def get_scheduled_escalation_jobs(routine: str):
    """Return the pending escalation jobs for a routine."""
    if _scheduler is None:
        return []
    prefix = _escalation_job_prefix(routine)
    return [job for job in _scheduler.get_jobs() if job.id.startswith(prefix)]


def _remove_job(scheduler: BackgroundScheduler, job_id: str) -> None:
    try:
        scheduler.remove_job(job_id)
    except JobLookupError:
        # A one-off job may already have fired and been removed.
        pass


def _cancel_escalation_jobs(routine: str) -> None:
    """Remove pending escalation jobs that were scheduled with stale settings."""
    scheduler = _scheduler
    if scheduler is None:
        return
    for job in get_scheduled_escalation_jobs(routine):
        _remove_job(scheduler, job.id)


def _schedule_escalation(routine: str, escalation_minutes: int) -> None:
    """Schedule a follow-up for this reminder occurrence unless disabled."""
    scheduler = _scheduler
    if scheduler is None or not escalation_minutes:
        return
    run_date = datetime.now() + timedelta(minutes=escalation_minutes)
    scheduler.add_job(
        send_escalation_if_needed,
        trigger=DateTrigger(run_date=run_date),
        args=[routine],
        id=f"{_escalation_job_prefix(routine)}{uuid4().hex}",
    )


def reschedule_reminder(routine: str, reminder_time: str | None) -> None:
    """Remove any existing job for routine, then add a daily cron job at reminder_time ('HH:MM', local time) if set; also cancels stale pending escalations."""
    _cancel_escalation_jobs(routine)
    scheduler = _scheduler
    if scheduler is None:
        return
    job_id = _job_id(routine)
    _remove_job(scheduler, job_id)
    if reminder_time is None:
        return
    hour, minute = (int(part) for part in reminder_time.split(":"))
    scheduler.add_job(
        send_reminder_push,
        trigger=CronTrigger(hour=hour, minute=minute),
        args=[routine],
        id=job_id,
        replace_existing=True,
    )


def reschedule_escalation(routine: str) -> None:
    """Cancel the routine's pending escalation jobs after its window changes."""
    _cancel_escalation_jobs(routine)


def start_scheduler() -> None:
    """Start a fresh background scheduler and schedule jobs for any currently configured reminder times."""
    global _scheduler
    _scheduler = BackgroundScheduler()
    _scheduler.start()
    db = database.SessionLocal()
    try:
        current = crud.get_settings(db)
    finally:
        db.close()
    for routine in ROUTINES:
        reschedule_reminder(routine, getattr(current, f"{routine}_reminder_time"))


def stop_scheduler() -> None:
    """Shut down and discard the background scheduler."""
    global _scheduler
    if _scheduler is not None:
        _scheduler.shutdown(wait=False)
        _scheduler = None
