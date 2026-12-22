import type { AchievementStatus, ApprovalResult, BonusChore, BonusChoreCreate, BonusChoreToggleResult, BonusChoreUpdate, CarrotAdjustment, Child, ChildBalance, ChildCreate, ChildUpdate, Completion, DailySummary, Goal, GoalCreate, GoalUpdate, PayoutHistory, Payout, PendingCompletion, RangeSummary, RedemptionRequest, RedemptionStatus, Reward, RewardCreate, RewardImportResult, RewardUpdate, Settings, SettingsUpdate, StreakSummary, Task, TaskAssignmentUpdate, TaskCreate, TaskUpdate, ToggleResult } from "./types";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: {
      "Content-Type": "application/json",
    },
    ...init,
  });
  if (!res.ok) throw new Error(`API ${res.status}: ${await res.text()}`);
  if (res.status === 204) return undefined as T;
  return res.json();
}

export function fetchTasks(routine?: string, activeOnly = true, childId?: number): Promise<Task[]> {
  const params = new URLSearchParams();
  if (routine) params.set("routine", routine);
  params.set("active_only", String(activeOnly));
  if (childId !== undefined) params.set("child_id", String(childId));
  return req(`/api/tasks?${params}`);
}

/** Replace the per-child assignment list for a task; empty array restores global visibility. */
export function setTaskAssignments(id: number, data: TaskAssignmentUpdate): Promise<Task> {
  return req(`/api/tasks/${id}/assignments`, { method: "PUT", body: JSON.stringify(data) });
}

export function createTask(data: TaskCreate): Promise<Task> {
  return req("/api/tasks", { method: "POST", body: JSON.stringify(data) });
}

export function updateTask(id: number, data: TaskUpdate): Promise<Task> {
  return req(`/api/tasks/${id}`, { method: "PUT", body: JSON.stringify(data) });
}

/** Move a task one position within its routine atomically. */
export function reorderTask(id: number, direction: -1 | 1): Promise<void> {
  return req(`/api/tasks/${id}/reorder`, { method: "POST", body: JSON.stringify({ direction }) });
}

export function deleteTask(id: number): Promise<void> {
  return req(`/api/tasks/${id}`, { method: "DELETE" });
}

/** Return all child profiles in creation order. Rejects HTTP errors with status and response text; propagates network, response-reading, and JSON parsing failures. */
export function fetchChildren(): Promise<Child[]> {
  return req("/api/children");
}

/** Persist and return a child profile; omitted avatar and color use API defaults. Rejects HTTP errors with status and response text; propagates network, response-reading, and JSON parsing failures. */
export function createChild(data: ChildCreate): Promise<Child> {
  return req("/api/children", { method: "POST", body: JSON.stringify(data) });
}

/** Persist supplied profile fields and return the child, preserving omitted fields; a missing child rejects with HTTP 404. Rejects HTTP errors with status and response text; propagates network, response-reading, and JSON parsing failures. */
export function updateChild(id: number, data: ChildUpdate): Promise<Child> {
  return req(`/api/children/${id}`, { method: "PUT", body: JSON.stringify(data) });
}

/** Delete a child and their completions, resolving to undefined on HTTP 204; a missing child rejects with HTTP 404. Rejects HTTP errors with status and response text; propagates network, response-reading, and JSON parsing failures. */
export function deleteChild(id: number): Promise<void> {
  return req(`/api/children/${id}`, { method: "DELETE" });
}

/** Return a child's carrot balance and its dollar equivalent at the configured conversion rate; a missing child rejects with HTTP 404. */
export function fetchBalance(childId: number): Promise<ChildBalance> {
  return req(`/api/children/${childId}/balance`);
}

/** Return completions of active tasks for a YYYY-MM-DD date, optionally filtered by nonempty routine; omitted childId selects only completions with no child. Rejects HTTP errors with status and response text; propagates network, response-reading, and JSON parsing failures. */
export function fetchCompletions(date: string, routine?: string, childId?: number): Promise<Completion[]> {
  const params = new URLSearchParams({ date });
  if (routine) params.set("routine", routine);
  if (childId !== undefined) params.set("child_id", String(childId));
  return req(`/api/completions?${params}`);
}

/** Toggle a task for a YYYY-MM-DD date and optional child (omitted means no child); return created with a new or concurrently inserted completion, or deleted with null; a missing child rejects with HTTP 404. Rejects HTTP errors with status and response text; propagates network, response-reading, and JSON parsing failures. */
export function toggleCompletion(task_id: number, completion_date: string, child_id?: number): Promise<ToggleResult> {
  return req("/api/completions/toggle", {
    method: "POST",
    body: JSON.stringify({ task_id, completion_date, child_id: child_id ?? null }),
  });
}

export function fetchSummary(date: string): Promise<DailySummary> {
  return req(`/api/summary?date=${date}`);
}

/**
 * Fetch daily carrot totals for inclusive YYYY-MM-DD bounds (at most 366 days).
 * Rejects reversed ranges and HTTP errors with status and response text, and
 * propagates network, response-reading, and JSON parsing failures.
 */
export function fetchRangeSummary(startDate: string, endDate: string, childId?: number): Promise<RangeSummary> {
  const params = new URLSearchParams({ start_date: startDate, end_date: endDate });
  if (childId !== undefined) params.set("child_id", String(childId));
  return req(`/api/summary/range?${params}`);
}

/** Return rewards cheapest first; pass activeOnly for the child-facing catalog. */
export function fetchRewards(activeOnly = false): Promise<Reward[]> {
  return req(`/api/rewards?active_only=${activeOnly}`);
}

export function createReward(data: RewardCreate): Promise<Reward> {
  return req("/api/rewards", { method: "POST", body: JSON.stringify(data) });
}

export function updateReward(id: number, data: RewardUpdate): Promise<Reward> {
  return req(`/api/rewards/${id}`, { method: "PUT", body: JSON.stringify(data) });
}

export function deleteReward(id: number): Promise<void> {
  return req(`/api/rewards/${id}`, { method: "DELETE" });
}

/** Fetch a product page and extract its name, price, and image; rejects with HTTP 422 if it can't be fetched or parsed. */
export function importReward(url: string): Promise<RewardImportResult> {
  return req("/api/rewards/import", { method: "POST", body: JSON.stringify({ url }) });
}

/** Return redemption requests oldest first, optionally filtered by child and status. */
export function fetchRedemptions(childId?: number, status?: RedemptionStatus): Promise<RedemptionRequest[]> {
  const params = new URLSearchParams();
  if (childId !== undefined) params.set("child_id", String(childId));
  if (status) params.set("status", status);
  return req(`/api/redemptions?${params}`);
}

/** Request a reward for a child; rejects with HTTP 409 if it is inactive or costs more than the balance. */
export function requestRedemption(childId: number, rewardId: number): Promise<RedemptionRequest> {
  return req("/api/redemptions", { method: "POST", body: JSON.stringify({ child_id: childId, reward_id: rewardId }) });
}

/** Approve a pending request, deducting its cost; rejects with HTTP 409 if already resolved or unaffordable. */
export function approveRedemption(id: number): Promise<RedemptionRequest> {
  return req(`/api/redemptions/${id}/approve`, { method: "POST" });
}

/** Deny a pending request without deducting carrots. */
export function denyRedemption(id: number): Promise<RedemptionRequest> {
  return req(`/api/redemptions/${id}/deny`, { method: "POST" });
}

/** Return a child's goals, active first then completed. */
export function fetchGoals(childId: number): Promise<Goal[]> {
  return req(`/api/goals?child_id=${childId}`);
}

/** Create a savings goal; rejects with HTTP 404 if the child is missing. */
export function createGoal(data: GoalCreate): Promise<Goal> {
  return req("/api/goals", { method: "POST", body: JSON.stringify(data) });
}

/** Update a goal's name or target; rejects with HTTP 404 if missing. */
export function updateGoal(id: number, data: GoalUpdate): Promise<Goal> {
  return req(`/api/goals/${id}`, { method: "PUT", body: JSON.stringify(data) });
}

/** Delete a goal; rejects with HTTP 404 if missing. */
export function deleteGoal(id: number): Promise<void> {
  return req(`/api/goals/${id}`, { method: "DELETE" });
}

/** Mark a goal completed now; rejects with HTTP 404 if missing. */
export function completeGoal(id: number): Promise<Goal> {
  return req(`/api/goals/${id}/complete`, { method: "POST" });
}

/** Return current application settings. */
export function fetchSettings(): Promise<Settings> {
  return req("/api/settings");
}

const SETTINGS_WRITE_TIMEOUT_MS = 10_000;

/** Update one or more settings; omitted fields are unchanged, and an explicit null clears a clearable field (e.g. a reminder time). */
export function updateSettings(data: SettingsUpdate): Promise<Settings> {
  return req("/api/settings", {
    method: "PUT",
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(SETTINGS_WRITE_TIMEOUT_MS),
  });
}

/** Return every achievement with the given child's unlock state for each. */
export function fetchAchievements(childId: number): Promise<AchievementStatus[]> {
  return req(`/api/achievements?child_id=${childId}`);
}

/** Return current and longest completion streaks, optionally scoped to a routine and/or child. */
export function fetchStreaks(routine?: string, childId?: number): Promise<StreakSummary> {
  const params = new URLSearchParams();
  if (routine) params.set("routine", routine);
  if (childId !== undefined) params.set("child_id", String(childId));
  return req(`/api/streaks?${params}`);
}

/** Return bonus chores newest date first, optionally for one YYYY-MM-DD date and/or those open to one child. */
export function fetchBonusChores(date?: string, childId?: number): Promise<BonusChore[]> {
  const params = new URLSearchParams();
  if (date) params.set("date", date);
  if (childId !== undefined) params.set("child_id", String(childId));
  return req(`/api/bonus-chores?${params}`);
}

export function createBonusChore(data: BonusChoreCreate): Promise<BonusChore> {
  return req("/api/bonus-chores", { method: "POST", body: JSON.stringify(data) });
}

export function updateBonusChore(id: number, data: BonusChoreUpdate): Promise<BonusChore> {
  return req(`/api/bonus-chores/${id}`, { method: "PUT", body: JSON.stringify(data) });
}

/** Delete a bonus chore; rejects with HTTP 409 once any child has completed it. */
export function deleteBonusChore(id: number): Promise<void> {
  return req(`/api/bonus-chores/${id}`, { method: "DELETE" });
}

/** Complete or undo a bonus chore for a child, crediting or debiting carrots. */
export function toggleBonusChore(id: number, childId: number): Promise<BonusChoreToggleResult> {
  return req(`/api/bonus-chores/${id}/toggle`, { method: "POST", body: JSON.stringify({ child_id: childId }) });
}

/** Return completions awaiting a parent check, oldest first. */
export function fetchPendingCompletions(): Promise<PendingCompletion[]> {
  return req("/api/completions/pending");
}

/** Approve a pending completion, crediting carrots; rejects with HTTP 409 if it was already resolved. */
export function approveCompletion(id: number): Promise<ApprovalResult> {
  return req(`/api/completions/${id}/approve`, { method: "POST" });
}

/** Reject a pending completion so the task is not done again; rejects with HTTP 409 if it was already resolved. */
export function rejectCompletion(id: number): Promise<void> {
  return req(`/api/completions/${id}/reject`, { method: "POST" });
}

/** Return a child's most recent manual carrot adjustments, newest first. */
export function fetchAdjustments(childId: number, limit = 5): Promise<CarrotAdjustment[]> {
  return req(`/api/children/${childId}/adjustments?limit=${limit}`);
}

/** Add (positive) or deduct (negative) carrots with a reason; rejects with HTTP 409 if a deduction exceeds the balance. */
export function createAdjustment(childId: number, amount: number, reason: string): Promise<CarrotAdjustment> {
  return req(`/api/children/${childId}/adjustments`, { method: "POST", body: JSON.stringify({ amount, reason }) });
}

/** Return a child's most recent payouts, newest first, with lifetime totals. */
export function fetchPayouts(childId: number, limit = 5): Promise<PayoutHistory> {
  return req(`/api/children/${childId}/payouts?limit=${limit}`);
}

/** Record carrots cashed out for a child at the current rate; rejects with HTTP 409 if it exceeds the balance. */
export function createPayout(childId: number, carrots: number, note?: string): Promise<Payout> {
  return req(`/api/children/${childId}/payouts`, { method: "POST", body: JSON.stringify({ carrots, note: note || null }) });
}
