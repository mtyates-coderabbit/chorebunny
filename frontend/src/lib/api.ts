import type { AchievementStatus, Child, ChildBalance, ChildCreate, ChildUpdate, Completion, DailySummary, Goal, GoalCreate, GoalUpdate, ParentLockStatus, ParentUnlockResult, RangeSummary, RedemptionRequest, RedemptionStatus, Reward, RewardCreate, RewardImportResult, RewardUpdate, Settings, SettingsUpdate, StreakSummary, Task, TaskAssignmentUpdate, TaskCreate, TaskUpdate, ToggleResult } from "./types";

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

/** Return whether a parent PIN is set and whether this browser holds a valid unlock. */
export function fetchParentLock(): Promise<ParentLockStatus> {
  return req("/api/parent-lock");
}

/** Exchange the parent PIN for an unlock stored as an HttpOnly cookie; rejects with HTTP 403 for a wrong PIN and 429 during lockout. */
export function unlockParent(pin: string): Promise<ParentUnlockResult> {
  return req("/api/parent-lock/unlock", { method: "POST", body: JSON.stringify({ pin }) });
}

/** Revoke every parent unlock and clear this browser's unlock cookie. */
export function lockParent(): Promise<void> {
  return req("/api/parent-lock/lock", { method: "POST" });
}

/** Set or change the parent PIN (currentPin required when one is set) and keep this browser unlocked; rejects with HTTP 403 for a wrong current PIN. */
export function setParentPin(newPin: string, currentPin?: string): Promise<ParentUnlockResult> {
  return req("/api/parent-lock/pin", { method: "PUT", body: JSON.stringify({ new_pin: newPin, current_pin: currentPin }) });
}

/** Remove the parent PIN after verifying the current one; rejects with HTTP 403 for a wrong PIN. */
export function clearParentPin(currentPin: string): Promise<void> {
  return req("/api/parent-lock/pin", { method: "DELETE", body: JSON.stringify({ current_pin: currentPin }) });
}

/** Return the HTTP status carried by an error thrown from these API helpers, if any. */
export function apiErrorStatus(error: unknown): number | undefined {
  const match = error instanceof Error ? /^API (\d{3})/.exec(error.message) : null;
  return match ? Number(match[1]) : undefined;
}
