"""CRUD endpoints for child profiles."""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app import crud, schemas
from app.database import get_db

router = APIRouter(prefix="/children", tags=["children"])


@router.get("", response_model=list[schemas.Child])
def list_children(db: Session = Depends(get_db)) -> list[schemas.Child]:
    """Return all child profiles in creation order."""
    return crud.get_children(db)


@router.post("", response_model=schemas.Child, status_code=201)
def create_child(data: schemas.ChildCreate, db: Session = Depends(get_db)) -> schemas.Child:
    """Create a new child profile."""
    return crud.create_child(db, data)


@router.put("/{child_id}", response_model=schemas.Child)
def update_child(child_id: int, data: schemas.ChildUpdate, db: Session = Depends(get_db)) -> schemas.Child:
    """Persist supplied name, avatar, or color fields and return the child, preserving omitted fields; raise HTTPException(404) if missing."""
    child = crud.update_child(db, child_id, data)
    if not child:
        raise HTTPException(status_code=404, detail="Child not found")
    return child


@router.delete("/{child_id}", status_code=204)
def delete_child(child_id: int, db: Session = Depends(get_db)) -> None:
    """Delete a child profile and cascade-delete all their completions; raise HTTPException(404) if the child is missing."""
    if not crud.delete_child(db, child_id):
        raise HTTPException(status_code=404, detail="Child not found")


@router.get("/{child_id}/balance", response_model=schemas.ChildBalance)
def get_balance(child_id: int, db: Session = Depends(get_db)) -> schemas.ChildBalance:
    """Return the child's carrot balance and its dollar equivalent; raise HTTPException(404) if the child is missing."""
    balance = crud.get_balance(db, child_id)
    if balance is None:
        raise HTTPException(status_code=404, detail="Child not found")
    return balance


@router.get("/{child_id}/adjustments", response_model=list[schemas.CarrotAdjustment])
def list_adjustments(
    child_id: int, limit: int = Query(default=10, ge=1, le=100), db: Session = Depends(get_db)
) -> list[schemas.CarrotAdjustment]:
    """Return the child's most recent manual carrot adjustments, newest first; raise HTTPException(404) if the child is missing."""
    adjustments = crud.get_carrot_adjustments(db, child_id, limit)
    if adjustments is None:
        raise HTTPException(status_code=404, detail="Child not found")
    return adjustments


@router.post("/{child_id}/adjustments", response_model=schemas.CarrotAdjustment, status_code=201)
def create_adjustment(
    child_id: int, data: schemas.CarrotAdjustmentCreate, db: Session = Depends(get_db)
) -> schemas.CarrotAdjustment:
    """Add or deduct carrots with a reason; 404 if the child is missing, 409 if a deduction exceeds the balance."""
    result = crud.create_carrot_adjustment(db, child_id, data)
    if result == "child_not_found":
        raise HTTPException(status_code=404, detail="Child not found")
    if result == "insufficient_balance":
        raise HTTPException(status_code=409, detail="That deduction would take the balance below zero")
    return result


@router.get("/{child_id}/payouts", response_model=schemas.PayoutHistory)
def list_payouts(
    child_id: int, limit: int = Query(default=10, ge=1, le=100), db: Session = Depends(get_db)
) -> schemas.PayoutHistory:
    """Return the child's recent allowance payouts and lifetime totals; raise HTTPException(404) if the child is missing."""
    history = crud.get_payout_history(db, child_id, limit)
    if history is None:
        raise HTTPException(status_code=404, detail="Child not found")
    return history


@router.post("/{child_id}/payouts", response_model=schemas.Payout, status_code=201)
def create_payout(child_id: int, data: schemas.PayoutCreate, db: Session = Depends(get_db)) -> schemas.Payout:
    """Record carrots cashed out at the current rate; 404 if the child is missing, 409 if it exceeds the balance."""
    result = crud.create_payout(db, child_id, data)
    if result == "child_not_found":
        raise HTTPException(status_code=404, detail="Child not found")
    if result == "insufficient_balance":
        raise HTTPException(status_code=409, detail="Can't pay out more carrots than the balance")
    return result
