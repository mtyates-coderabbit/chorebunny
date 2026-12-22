"""Endpoints for one-off bonus chores that sit outside the daily routines."""

from datetime import date as date_type
from typing import NoReturn

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app import crud, schemas
from app.database import get_db

router = APIRouter(prefix="/bonus-chores", tags=["bonus-chores"])

_ERRORS = {
    "not_found": (404, "Bonus chore not found"),
    "child_not_found": (404, "Child not found"),
    "not_for_child": (409, "This bonus chore is for another child"),
    "has_completions": (409, "This bonus chore has been completed and is kept in history"),
}


def _raise(code: str) -> NoReturn:
    """Raise the HTTP error mapped to a crud error code."""
    status_code, detail = _ERRORS[code]
    raise HTTPException(status_code=status_code, detail=detail)


@router.get("", response_model=list[schemas.BonusChore])
def list_bonus_chores(
    date: date_type | None = None, child_id: int | None = None, db: Session = Depends(get_db)
) -> list[schemas.BonusChore]:
    """Return bonus chores newest first, optionally for one date and/or those open to one child."""
    return crud.get_bonus_chores(db, chore_date=date, child_id=child_id)


@router.post("", response_model=schemas.BonusChore, status_code=201)
def create_bonus_chore(data: schemas.BonusChoreCreate, db: Session = Depends(get_db)) -> schemas.BonusChore:
    """Create a bonus chore; 404 if the named child doesn't exist."""
    chore = crud.create_bonus_chore(db, data)
    if chore is None:
        _raise("child_not_found")
    return chore


@router.put("/{chore_id}", response_model=schemas.BonusChore)
def update_bonus_chore(
    chore_id: int, data: schemas.BonusChoreUpdate, db: Session = Depends(get_db)
) -> schemas.BonusChore:
    """Partially update a bonus chore; 404 if it or the named child doesn't exist."""
    result = crud.update_bonus_chore(db, chore_id, data)
    if isinstance(result, str):
        _raise(result)
    return result


@router.delete("/{chore_id}", status_code=204)
def delete_bonus_chore(chore_id: int, db: Session = Depends(get_db)) -> None:
    """Delete an uncompleted bonus chore; 409 once any child has completed it."""
    error = crud.delete_bonus_chore(db, chore_id)
    if error:
        _raise(error)


@router.post("/{chore_id}/toggle", response_model=schemas.BonusChoreToggleResult)
def toggle_bonus_chore(
    chore_id: int, data: schemas.BonusChoreToggleRequest, db: Session = Depends(get_db)
) -> schemas.BonusChoreToggleResult:
    """Complete or undo a bonus chore for a child, crediting or debiting carrots; 409 if it belongs to another child."""
    result = crud.toggle_bonus_chore(db, chore_id, data.child_id)
    if isinstance(result, str):
        _raise(result)
    return result
