from datetime import date as date_type
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app import crud, schemas
from app.database import get_db

router = APIRouter(tags=["completions"])
MAX_RANGE_DAYS = 366


@router.get("/completions", response_model=list[schemas.Completion])
def list_completions(
    date: date_type | None = None,
    routine: str | None = None,
    child_id: int | None = None,
    db: Session = Depends(get_db),
):
    """List completions of active tasks for the date (default: today on the server), optionally filtered by nonempty routine; omitted child_id selects only completions with no child."""
    completion_date = date or date_type.today()
    return crud.get_completions(db, completion_date=completion_date, routine=routine, child_id=child_id)


@router.post("/completions/toggle", response_model=schemas.ToggleResult)
def toggle_completion(data: schemas.CompletionToggleRequest, db: Session = Depends(get_db)):
    """Persist a task/date toggle and return its action and completion (None on deletion); omitted child_id selects no child; raise HTTPException(404) for a missing task or child, 409 when completing a task on an unscheduled weekday, and propagate unhandled database errors."""
    result = crud.toggle_completion(
        db, task_id=data.task_id, completion_date=data.completion_date, child_id=data.child_id
    )
    if result is None:
        detail = "Task not found" if not crud.task_exists(db, data.task_id) else "Child not found"
        raise HTTPException(status_code=404, detail=detail)
    if result == "not_scheduled":
        raise HTTPException(status_code=409, detail="Task is not scheduled on this day")
    return result


@router.get("/summary", response_model=schemas.DailySummary)
def get_summary(date: date_type | None = None, child_id: int | None = None, db: Session = Depends(get_db)):
    """Return carrot totals for the date; omitted child_id aggregates completions from any child."""
    summary_date = date or date_type.today()
    return crud.get_daily_summary(db, summary_date=summary_date, child_id=child_id)


@router.get("/streaks", response_model=schemas.StreakSummary)
def get_streaks(
    routine: Literal["morning", "evening"] | None = None,
    child_id: int | None = None,
    db: Session = Depends(get_db),
):
    """Return current and longest completion streaks, optionally scoped to a routine and/or child."""
    return crud.get_streaks(db, routine=routine, child_id=child_id)


@router.get("/summary/range", response_model=schemas.RangeSummary)
def get_range_summary(
    start_date: date_type,
    end_date: date_type,
    child_id: int | None = None,
    db: Session = Depends(get_db),
):
    """Return carrot totals for an inclusive range of at most 366 days.

    Totals use currently active tasks and their current values. Missing
    completions earn zero. Reversed or oversized ranges are rejected.
    Optionally scoped to a single child via child_id.
    """
    if start_date > end_date:
        raise HTTPException(status_code=422, detail="start_date must be on or before end_date")
    if (end_date - start_date).days + 1 > MAX_RANGE_DAYS:
        raise HTTPException(status_code=422, detail=f"Date range must not exceed {MAX_RANGE_DAYS} days")
    return crud.get_range_summary(db, start_date=start_date, end_date=end_date, child_id=child_id)


_APPROVAL_ERRORS = {
    "not_found": (404, "Completion not found"),
    "not_pending": (409, "Completion is not waiting for a parent check"),
}


@router.get("/completions/pending", response_model=list[schemas.PendingCompletion])
def list_pending_completions(db: Session = Depends(get_db)) -> list[schemas.PendingCompletion]:
    """Return completions awaiting a parent check, oldest first."""
    return crud.get_pending_completions(db)


@router.post("/completions/{completion_id}/approve", response_model=schemas.ApprovalResult)
def approve_completion(completion_id: int, db: Session = Depends(get_db)) -> schemas.ApprovalResult:
    """Approve a pending completion, crediting carrots and returning any new unlocks; 409 if it isn't pending."""
    result = crud.approve_completion(db, completion_id)
    if isinstance(result, str):
        status_code, detail = _APPROVAL_ERRORS[result]
        raise HTTPException(status_code=status_code, detail=detail)
    return result


@router.post("/completions/{completion_id}/reject", status_code=204)
def reject_completion(completion_id: int, db: Session = Depends(get_db)) -> None:
    """Reject a pending completion, returning the task to not done; 409 if it isn't pending."""
    error = crud.reject_completion(db, completion_id)
    if error:
        status_code, detail = _APPROVAL_ERRORS[error]
        raise HTTPException(status_code=status_code, detail=detail)
