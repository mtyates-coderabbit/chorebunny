"""Parent PIN storage, verification with lockout, and short-lived unlock tokens, all persisted as settings rows."""

import hashlib
import hmac
import secrets
import time
from threading import Lock

from fastapi import Depends, Header, HTTPException
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app import models
from app.database import get_db

PIN_HASH_KEY = "parent_pin_hash"
PIN_SALT_KEY = "parent_pin_salt"
FAILURES_KEY = "parent_pin_failures"
LOCKED_UNTIL_KEY = "parent_pin_locked_until"
SECRET_KEY = "parent_unlock_secret"

MAX_FAILURES = 5
LOCKOUT_SECONDS = 5 * 60
UNLOCK_TTL_SECONDS = 20 * 60

_lock = Lock()


class PinLockedOut(Exception):
    """Raised when PIN attempts are blocked until the given unix time."""

    def __init__(self, until: int) -> None:
        """Record the unix time when attempts are allowed again."""
        super().__init__(until)
        self.until = until


def _get(db: Session, key: str) -> str | None:
    """Return a raw settings value or None."""
    row = db.get(models.Setting, key)
    return row.value if row else None


def _put(db: Session, key: str, value: str | None) -> None:
    """Upsert a raw settings value (deleting the row when value is None) and flush so later reads see it."""
    if value is None:
        db.execute(delete(models.Setting).where(models.Setting.key == key))
        return
    row = db.get(models.Setting, key)
    if row:
        row.value = value
    else:
        db.add(models.Setting(key=key, value=value))
    db.flush()


def _hash_pin(pin: str, salt: bytes) -> bytes:
    """Derive a key from the PIN with scrypt."""
    return hashlib.scrypt(pin.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)


def _sign(secret: str, expires_at: int) -> str:
    """Return the HMAC signature binding an expiry to the current unlock secret."""
    return hmac.new(bytes.fromhex(secret), str(expires_at).encode(), hashlib.sha256).hexdigest()


def pin_is_set(db: Session) -> bool:
    """Return whether a parent PIN is configured."""
    return _get(db, PIN_HASH_KEY) is not None


def locked_until(db: Session) -> int | None:
    """Return the unix time a lockout ends, or None if attempts are currently allowed."""
    value = _get(db, LOCKED_UNTIL_KEY)
    if value is None or int(value) <= time.time():
        return None
    return int(value)


def _check_pin(db: Session, pin: str) -> bool:
    """Verify a PIN against the stored hash, recording failures and starting a lockout after too many; caller commits."""
    until = locked_until(db)
    if until is not None:
        raise PinLockedOut(until)
    salt, stored = _get(db, PIN_SALT_KEY), _get(db, PIN_HASH_KEY)
    if salt is None or stored is None:
        return False
    if hmac.compare_digest(_hash_pin(pin, bytes.fromhex(salt)), bytes.fromhex(stored)):
        _put(db, FAILURES_KEY, None)
        _put(db, LOCKED_UNTIL_KEY, None)
        return True
    failures = int(_get(db, FAILURES_KEY) or 0) + 1
    if failures >= MAX_FAILURES:
        _put(db, FAILURES_KEY, None)
        _put(db, LOCKED_UNTIL_KEY, str(int(time.time()) + LOCKOUT_SECONDS))
    else:
        _put(db, FAILURES_KEY, str(failures))
    return False


def _issue_token(db: Session) -> tuple[str, int]:
    """Return a signed unlock token and its expiry, creating the unlock secret if needed; caller commits."""
    secret = _get(db, SECRET_KEY)
    if secret is None:
        secret = secrets.token_hex(32)
        _put(db, SECRET_KEY, secret)
    expires_at = int(time.time()) + UNLOCK_TTL_SECONDS
    return f"{expires_at}.{_sign(secret, expires_at)}", expires_at


def verify_pin(db: Session, pin: str) -> tuple[str, int] | None:
    """Return a fresh unlock token and expiry for a correct PIN, or None if wrong; raise PinLockedOut during lockout."""
    with _lock:
        try:
            if not _check_pin(db, pin):
                return None
            return _issue_token(db)
        finally:
            db.commit()


def set_pin(db: Session, new_pin: str, current_pin: str | None) -> tuple[str, int] | None:
    """Set or replace the PIN (requiring the current one if set), revoke old tokens, and return a fresh token; None if the current PIN is wrong."""
    with _lock:
        try:
            if pin_is_set(db) and (current_pin is None or not _check_pin(db, current_pin)):
                return None
            salt = secrets.token_bytes(16)
            _put(db, PIN_SALT_KEY, salt.hex())
            _put(db, PIN_HASH_KEY, _hash_pin(new_pin, salt).hex())
            _put(db, SECRET_KEY, secrets.token_hex(32))
            return _issue_token(db)
        finally:
            db.commit()


def clear_pin(db: Session, current_pin: str) -> bool:
    """Remove the PIN and all lock state if the current PIN is correct; return whether it was cleared."""
    with _lock:
        try:
            if not _check_pin(db, current_pin):
                return False
            for key in (PIN_HASH_KEY, PIN_SALT_KEY, FAILURES_KEY, LOCKED_UNTIL_KEY, SECRET_KEY):
                _put(db, key, None)
            return True
        finally:
            db.commit()


def revoke_tokens(db: Session) -> None:
    """Invalidate every outstanding unlock token by rotating the secret."""
    with _lock:
        if _get(db, SECRET_KEY) is not None:
            _put(db, SECRET_KEY, secrets.token_hex(32))
            db.commit()


def token_expiry(db: Session, token: str | None) -> int | None:
    """Return the expiry of a valid, unexpired unlock token, or None."""
    secret = _get(db, SECRET_KEY)
    if not token or secret is None:
        return None
    expires_at, _, signature = token.partition(".")
    if not expires_at.isdigit() or int(expires_at) <= time.time():
        return None
    if not hmac.compare_digest(signature, _sign(secret, int(expires_at))):
        return None
    return int(expires_at)


def require_parent_unlock(
    x_parent_unlock: str | None = Header(default=None), db: Session = Depends(get_db)
) -> None:
    """Reject the request with 403 when a PIN is set and no valid unlock token is presented."""
    if pin_is_set(db) and token_expiry(db, x_parent_unlock) is None:
        raise HTTPException(status_code=403, detail="Parent PIN required")


ParentOnly = Depends(require_parent_unlock)
