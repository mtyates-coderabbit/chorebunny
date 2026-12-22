import base64
import re

from datetime import date, datetime
from typing import Annotated, Literal

from cryptography.hazmat.primitives.asymmetric import ec
from pydantic import BaseModel, ConfigDict, Field, HttpUrl, ValidationInfo, field_validator

from app.push_transport import validate_push_endpoint


ChildColor = Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")]
Weekday = Annotated[int, Field(ge=0, le=6)]
ActiveDays = Annotated[list[Weekday], Field(min_length=1)]


class ChildCreate(BaseModel):
    """Payload for creating a new child profile."""

    name: str
    avatar: str = "🐰"
    color: ChildColor = "#F97316"


class ChildUpdate(BaseModel):
    """Partial update payload for a child profile."""

    name: str = None
    avatar: str = None
    color: ChildColor = None


class Child(BaseModel):
    """Child profile returned from the API."""

    id: int
    name: str
    avatar: str
    color: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class TaskCreate(BaseModel):
    name: str
    description: str | None = None
    routine: Literal["morning", "evening"]
    carrot_value: int = Field(default=1, ge=1, le=5)
    estimated_minutes: int | None = Field(default=None, ge=1, le=180)
    sort_order: int = 0
    active_days: ActiveDays = Field(default_factory=lambda: list(range(7)))
    requires_approval: bool = False


class TaskUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    routine: Literal["morning", "evening"] | None = None
    carrot_value: int | None = Field(default=None, ge=1, le=5)
    estimated_minutes: int | None = Field(default=None, ge=1, le=180)
    is_active: bool | None = None
    sort_order: int | None = None
    active_days: ActiveDays | None = None
    requires_approval: bool | None = None

    @field_validator("name", "routine", "carrot_value", "is_active", "sort_order", "active_days", "requires_approval")
    @classmethod
    def _reject_explicit_null(
        cls: type["TaskUpdate"], v: str | int | bool | list[int] | None
    ) -> str | int | bool | list[int]:
        """Reject an explicit null for fields that are non-nullable on the Task model; omitted fields are unaffected."""
        if v is None:
            raise ValueError("must not be null")
        return v


class TaskReorder(BaseModel):
    """Move a task one position within its routine."""

    direction: Literal[-1, 1]


class Task(BaseModel):
    id: int
    name: str
    description: str | None
    routine: str
    carrot_value: int
    estimated_minutes: int | None
    is_active: bool
    sort_order: int
    created_at: datetime
    assigned_child_ids: list[int] = []
    active_days: list[int]
    requires_approval: bool

    model_config = ConfigDict(from_attributes=True)


class TaskAssignmentUpdate(BaseModel):
    """Replace all per-child assignments for a task; empty list restores global visibility."""

    child_ids: list[int]


class CompletionToggleRequest(BaseModel):
    """Payload for toggling a task completion on or off."""

    task_id: int
    child_id: int | None = None
    completion_date: date = Field(default_factory=date.today)


class Completion(BaseModel):
    """A task completion record returned from the API."""

    id: int
    task_id: int
    child_id: int | None
    completion_date: date
    status: Literal["pending", "approved"]
    completed_at: datetime

    model_config = ConfigDict(from_attributes=True)


class PendingCompletion(BaseModel):
    """A completion awaiting a parent check, with the task details a parent needs to decide."""

    id: int
    task_id: int
    task_name: str
    routine: str
    carrot_value: int
    child_id: int
    completion_date: date
    completed_at: datetime


class UnlockedAchievement(BaseModel):
    """An achievement newly unlocked by an action."""

    id: int
    name: str
    description: str
    icon: str
    unlocked_at: datetime


class ToggleResult(BaseModel):
    action: Literal["created", "deleted"]
    completion: Completion | None
    newly_unlocked: list[UnlockedAchievement] = Field(default_factory=list)


class ApprovalResult(BaseModel):
    """An approved completion and any achievements its carrots unlocked."""

    completion: Completion
    newly_unlocked: list[UnlockedAchievement] = Field(default_factory=list)


class AchievementStatus(BaseModel):
    """A badge definition paired with one child's unlock state for it."""

    id: int
    name: str
    description: str
    icon: str
    unlocked: bool
    unlocked_at: datetime | None

    model_config = ConfigDict(from_attributes=True)


class RoutineSummary(BaseModel):
    total_carrots: int
    earned_carrots: int
    total_count: int
    completed_count: int


class DailySummary(BaseModel):
    date: date
    morning: RoutineSummary
    evening: RoutineSummary
    total_carrots: int
    earned_carrots: int


class DayCarrots(BaseModel):
    date: date
    earned_carrots: int
    total_carrots: int
    morning_earned_carrots: int
    evening_earned_carrots: int


class TaskStat(BaseModel):
    task_id: int
    name: str
    routine: str
    count: int


class RangeSummary(BaseModel):
    start_date: date
    end_date: date
    days: list[DayCarrots]
    task_stats: list[TaskStat]


class StreakSummary(BaseModel):
    """Consecutive-day completion streaks for one routine (or all routines)."""

    current_streak: int
    longest_streak: int
    last_completion_date: date | None


_REMINDER_TIME_PATTERN = r"^([01]\d|2[0-3]):[0-5]\d$"


class Settings(BaseModel):
    """Application-wide settings returned from the API."""

    morning_cutoff_hour: int = Field(default=12, ge=0, le=23)
    carrots_per_dollar: int = Field(default=15, ge=1)
    morning_reminder_time: str | None = Field(default=None, pattern=_REMINDER_TIME_PATTERN)
    evening_reminder_time: str | None = Field(default=None, pattern=_REMINDER_TIME_PATTERN)
    morning_escalation_minutes: int = Field(default=15, ge=0)
    evening_escalation_minutes: int = Field(default=15, ge=0)


class ChildBalance(BaseModel):
    """A child's running carrot balance and its dollar equivalent at the configured conversion rate."""

    child_id: int
    current_balance: int
    lifetime_earned: int
    lifetime_redeemed: int
    dollar_value: float


class SettingsUpdate(BaseModel):
    """Partial settings update; omitted fields are unchanged. An explicit null for a reminder time clears it, disabling that reminder."""

    morning_cutoff_hour: int | None = Field(default=None, ge=0, le=23)
    carrots_per_dollar: int | None = Field(default=None, ge=1)
    morning_reminder_time: str | None = Field(default=None, pattern=_REMINDER_TIME_PATTERN)
    evening_reminder_time: str | None = Field(default=None, pattern=_REMINDER_TIME_PATTERN)
    morning_escalation_minutes: int | None = Field(default=None, ge=0)
    evening_escalation_minutes: int | None = Field(default=None, ge=0)

    @field_validator(
        "morning_cutoff_hour", "carrots_per_dollar", "morning_escalation_minutes", "evening_escalation_minutes"
    )
    @classmethod
    def _reject_explicit_null(cls: type["SettingsUpdate"], v: int | None) -> int:
        """Reject an explicit null for settings that always have a default; omitted fields are unaffected."""
        if v is None:
            raise ValueError("must not be null")
        return v


class RewardCreate(BaseModel):
    """Payload for creating a reward; carrot_cost must be a positive integer."""

    name: str = Field(pattern=r"\S")
    carrot_cost: int = Field(ge=1)
    is_active: bool = True
    image_url: str | None = None


class RewardUpdate(BaseModel):
    """Partial reward update; omitted fields are unchanged."""

    name: str | None = Field(default=None, pattern=r"\S")
    carrot_cost: int | None = Field(default=None, ge=1)
    is_active: bool | None = None
    image_url: str | None = None

    @field_validator("name", "carrot_cost", "is_active")
    @classmethod
    def _reject_explicit_null(cls: type["RewardUpdate"], v: str | int | bool | None) -> str | int | bool:
        """Reject an explicit null for fields that are non-nullable on the Reward model; omitted fields are unaffected."""
        if v is None:
            raise ValueError("must not be null")
        return v


class Reward(BaseModel):
    """Reward returned from the API."""

    id: int
    name: str
    carrot_cost: int
    is_active: bool
    image_url: str | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class RewardImportRequest(BaseModel):
    """Payload naming a product page URL to import reward fields from."""

    url: HttpUrl


class RewardImportResult(BaseModel):
    """Product name, price, and image extracted from a product page, plus a suggested carrot cost at the current conversion rate."""

    name: str
    price: float
    image_url: str | None
    suggested_carrot_cost: int


class RedemptionRequestCreate(BaseModel):
    """Payload for a child requesting a reward."""

    child_id: int
    reward_id: int


class RedemptionRequest(BaseModel):
    """Redemption request returned from the API; reward_id is None once the reward has been deleted."""

    id: int
    child_id: int
    reward_id: int | None
    reward_name: str
    carrot_cost: int
    status: Literal["pending", "approved", "denied"]
    created_at: datetime
    resolved_at: datetime | None

    model_config = ConfigDict(from_attributes=True)


class GoalCreate(BaseModel):
    """Payload for creating a savings goal; target_dollars must be finite and positive."""

    child_id: int
    name: str = Field(pattern=r"\S")
    target_dollars: float = Field(gt=0, allow_inf_nan=False)


class GoalUpdate(BaseModel):
    """Partial goal update; omitted fields are unchanged."""

    name: str | None = Field(default=None, pattern=r"\S")
    target_dollars: float | None = Field(default=None, gt=0, allow_inf_nan=False)

    @field_validator("name", "target_dollars")
    @classmethod
    def _reject_explicit_null(cls: type["GoalUpdate"], v: str | float | None) -> str | float:
        """Reject an explicit null for fields that are non-nullable on the Goal model; omitted fields are unaffected."""
        if v is None:
            raise ValueError("must not be null")
        return v


class PushSubscriptionKeys(BaseModel):
    """The Web Push encryption keys for a subscription, per the Web Push spec."""

    p256dh: str = Field(min_length=1)
    auth: str = Field(min_length=1)

    @field_validator("p256dh", "auth")
    @classmethod
    def _validate_key(cls, value: str, info: ValidationInfo) -> str:
        if not re.fullmatch(r"[A-Za-z0-9_-]+={0,2}", value):
            raise ValueError("Expected base64url key")
        unpadded = value.rstrip("=")
        raw = base64.b64decode(unpadded + "=" * (-len(unpadded) % 4), altchars=b"-_", validate=True)
        canonical = base64.urlsafe_b64encode(raw).decode()
        if value not in (canonical, canonical.rstrip("=")):
            raise ValueError("Expected canonical base64url key")
        if info.field_name == "auth":
            if len(raw) != 16:
                raise ValueError("Auth secret must be 16 bytes")
        else:
            if len(raw) != 65 or raw[0] != 4:
                raise ValueError("Expected an uncompressed P-256 public key")
            ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), raw)
        return value


class PushSubscriptionCreate(BaseModel):
    """Payload for registering a Web Push subscription; re-registering the same endpoint updates it."""

    endpoint: str = Field(min_length=1)
    keys: PushSubscriptionKeys
    child_id: int | None = None

    @field_validator("endpoint")
    @classmethod
    def _validate_endpoint(cls, value: str) -> str:
        return validate_push_endpoint(value)


class PushSubscriptionDelete(BaseModel):
    """Payload identifying a push subscription to remove by endpoint."""

    endpoint: str = Field(min_length=1)


class PushSubscription(BaseModel):
    """Push subscription returned from the API."""

    id: int
    endpoint: str
    child_id: int | None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class Goal(BaseModel):
    """Savings goal returned from the API, with progress computed from carrots earned since created_at."""

    id: int
    child_id: int
    name: str
    target_dollars: float
    earned_dollars: float
    progress_percent: float
    created_at: datetime
    completed_at: datetime | None

    model_config = ConfigDict(from_attributes=True)


class BonusChoreCreate(BaseModel):
    """Payload for a one-off chore on chore_date; omitted child_id means every child can do it."""

    name: str = Field(pattern=r"\S")
    carrot_value: int = Field(ge=1, le=10)
    chore_date: date
    child_id: int | None = None


class BonusChoreUpdate(BaseModel):
    """Partial bonus chore update; an explicit null child_id opens it to every child."""

    name: str | None = Field(default=None, pattern=r"\S")
    carrot_value: int | None = Field(default=None, ge=1, le=10)
    chore_date: date | None = None
    child_id: int | None = None

    @field_validator("name", "carrot_value", "chore_date")
    @classmethod
    def _reject_explicit_null(cls: type["BonusChoreUpdate"], v: str | int | date | None) -> str | int | date:
        """Reject an explicit null for fields that are non-nullable on the BonusChore model; omitted fields are unaffected."""
        if v is None:
            raise ValueError("must not be null")
        return v


class BonusChore(BaseModel):
    """Bonus chore returned from the API with the children who have completed it."""

    id: int
    name: str
    carrot_value: int
    chore_date: date
    child_id: int | None
    created_at: datetime
    completed_child_ids: list[int]

    model_config = ConfigDict(from_attributes=True)


class BonusChoreToggleRequest(BaseModel):
    """Identifies the child completing or un-completing a bonus chore."""

    child_id: int


class BonusChoreToggleResult(BaseModel):
    """Outcome of a bonus chore toggle, with any achievements the credited carrots unlocked."""

    action: Literal["created", "deleted"]
    newly_unlocked: list[UnlockedAchievement] = Field(default_factory=list)


class CarrotAdjustmentCreate(BaseModel):
    """A signed, non-zero carrot change with a short required reason."""

    amount: int = Field(ge=-1000, le=1000)
    reason: str = Field(pattern=r"\S", max_length=100)

    @field_validator("amount")
    @classmethod
    def _reject_zero(cls: type["CarrotAdjustmentCreate"], v: int) -> int:
        """Reject a zero adjustment, which would only add noise to the ledger."""
        if v == 0:
            raise ValueError("must not be zero")
        return v


class CarrotAdjustment(BaseModel):
    """A ledger entry for a parent's manual carrot adjustment."""

    id: int
    child_id: int
    amount: int
    reason: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class PayoutCreate(BaseModel):
    """Carrots to cash out for a child, with an optional note and payout date (default today)."""

    carrots: int = Field(ge=1)
    note: str | None = Field(default=None, max_length=200)
    payout_date: date = Field(default_factory=date.today)


class Payout(BaseModel):
    """A recorded allowance payout and its dollar value at the rate used."""

    id: int
    child_id: int
    carrots: int
    dollars: float
    payout_date: date
    note: str | None
    created_at: datetime


class PayoutHistory(BaseModel):
    """A child's recent payouts, newest first, with lifetime totals across all payouts."""

    lifetime_carrots: int
    lifetime_dollars: float
    payouts: list[Payout]
