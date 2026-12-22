"""Endpoints for the parent PIN: status, unlock, lock, and set/change/clear."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy.orm import Session

from app import parent_lock, schemas
from app.database import get_db

router = APIRouter(prefix="/parent-lock", tags=["parent-lock"])


def _utc(timestamp: int | None) -> datetime | None:
    """Convert a unix timestamp to an aware UTC datetime."""
    return None if timestamp is None else datetime.fromtimestamp(timestamp, tz=timezone.utc)


def _locked_out(until: int) -> HTTPException:
    """Build the 429 returned while PIN attempts are locked out."""
    retry_after = max(1, until - int(datetime.now(timezone.utc).timestamp()))
    return HTTPException(
        status_code=429,
        detail={"message": "Too many wrong PINs. Try again later.", "locked_until": _utc(until).isoformat()},
        headers={"Retry-After": str(retry_after)},
    )


def _unlock_result(issued: tuple[str, int]) -> schemas.ParentUnlockResult:
    """Wrap an issued token and expiry in the response schema."""
    token, expires_at = issued
    return schemas.ParentUnlockResult(token=token, unlocked_until=_utc(expires_at))


@router.get("", response_model=schemas.ParentLockStatus)
def get_status(
    x_parent_unlock: str | None = Header(default=None), db: Session = Depends(get_db)
) -> schemas.ParentLockStatus:
    """Report whether a PIN is set and whether the presented unlock token is valid; unlocked is always true with no PIN."""
    if not parent_lock.pin_is_set(db):
        return schemas.ParentLockStatus(pin_set=False, unlocked=True)
    expiry = parent_lock.token_expiry(db, x_parent_unlock)
    return schemas.ParentLockStatus(
        pin_set=True,
        unlocked=expiry is not None,
        unlocked_until=_utc(expiry),
        locked_until=_utc(parent_lock.locked_until(db)),
    )


@router.post("/unlock", response_model=schemas.ParentUnlockResult)
def unlock(data: schemas.ParentUnlockRequest, db: Session = Depends(get_db)) -> schemas.ParentUnlockResult:
    """Exchange a correct PIN for a short-lived unlock token; 403 if wrong, 409 if no PIN is set, 429 during lockout."""
    if not parent_lock.pin_is_set(db):
        raise HTTPException(status_code=409, detail="No parent PIN is set")
    try:
        issued = parent_lock.verify_pin(db, data.pin)
    except parent_lock.PinLockedOut as exc:
        raise _locked_out(exc.until) from exc
    if issued is None:
        raise HTTPException(status_code=403, detail="Wrong PIN")
    return _unlock_result(issued)


@router.post("/lock", status_code=204, dependencies=[Depends(parent_lock.require_parent_unlock)])
def lock(db: Session = Depends(get_db)) -> None:
    """Revoke every outstanding unlock token."""
    parent_lock.revoke_tokens(db)


@router.put("/pin", response_model=schemas.ParentUnlockResult)
def set_pin(data: schemas.ParentPinUpdate, db: Session = Depends(get_db)) -> schemas.ParentUnlockResult:
    """Set or change the PIN, revoking old tokens and returning a fresh one; 403 if the current PIN is missing or wrong, 429 during lockout."""
    try:
        issued = parent_lock.set_pin(db, data.new_pin, data.current_pin)
    except parent_lock.PinLockedOut as exc:
        raise _locked_out(exc.until) from exc
    if issued is None:
        raise HTTPException(status_code=403, detail="Wrong PIN")
    return _unlock_result(issued)


@router.delete("/pin", status_code=204)
def clear_pin(data: schemas.ParentPinClear, db: Session = Depends(get_db)) -> None:
    """Remove the PIN, restoring open access; 403 if the current PIN is wrong, 409 if none is set, 429 during lockout."""
    if not parent_lock.pin_is_set(db):
        raise HTTPException(status_code=409, detail="No parent PIN is set")
    try:
        cleared = parent_lock.clear_pin(db, data.current_pin)
    except parent_lock.PinLockedOut as exc:
        raise _locked_out(exc.until) from exc
    if not cleared:
        raise HTTPException(status_code=403, detail="Wrong PIN")
