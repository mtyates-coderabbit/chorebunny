export interface Task {
  id: number;
  name: string;
  description: string | null;
  routine: "morning" | "evening";
  carrot_value: number;
  estimated_minutes: number | null;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  assigned_child_ids: number[];
  active_days: number[];
  requires_approval: boolean;
}

export interface Child {
  id: number;
  name: string;
  avatar: string;
  color: string;
  created_at: string;
}

export interface ChildCreate {
  name: string;
  avatar?: string;
  color?: string;
}

export interface ChildUpdate {
  name?: string;
  avatar?: string;
  color?: string;
}

export interface Completion {
  id: number;
  task_id: number;
  child_id: number | null;
  completion_date: string;
  status: "pending" | "approved";
  completed_at: string;
}

/** A completion awaiting a parent check, with the task details needed to decide. */
export interface PendingCompletion {
  id: number;
  task_id: number;
  task_name: string;
  routine: "morning" | "evening";
  carrot_value: number;
  child_id: number;
  completion_date: string;
  completed_at: string;
}

export interface UnlockedAchievement {
  id: number;
  name: string;
  description: string;
  icon: string;
  unlocked_at: string;
}

export interface ToggleResult {
  action: "created" | "deleted";
  completion: Completion | null;
  newly_unlocked: UnlockedAchievement[];
}

export interface ApprovalResult {
  completion: Completion;
  newly_unlocked: UnlockedAchievement[];
}

export interface RoutineSummary {
  total_carrots: number;
  earned_carrots: number;
  total_count: number;
  completed_count: number;
}

export interface DailySummary {
  date: string;
  morning: RoutineSummary;
  evening: RoutineSummary;
  total_carrots: number;
  earned_carrots: number;
}

export interface TaskCreate {
  name: string;
  description?: string;
  routine: "morning" | "evening";
  carrot_value: number;
  estimated_minutes?: number;
  sort_order?: number;
  active_days?: number[];
  requires_approval?: boolean;
}

export interface TaskUpdate {
  name?: string;
  description?: string | null;
  routine?: "morning" | "evening";
  carrot_value?: number;
  estimated_minutes?: number | null;
  is_active?: boolean;
  sort_order?: number;
  active_days?: number[];
  requires_approval?: boolean;
}

export interface TaskAssignmentUpdate {
  child_ids: number[];
}

export interface DayCarrots {
  morning_earned_carrots: number;
  evening_earned_carrots: number;
  date: string;
  earned_carrots: number;
  total_carrots: number;
}

export interface TaskStat {
  task_id: number;
  name: string;
  routine: string;
  count: number;
}

export interface RangeSummary {
  start_date: string;
  end_date: string;
  days: DayCarrots[];
  task_stats: TaskStat[];
}

export interface ChildBalance {
  child_id: number;
  current_balance: number;
  lifetime_earned: number;
  lifetime_redeemed: number;
  dollar_value: number;
}

export interface StreakSummary {
  current_streak: number;
  longest_streak: number;
  last_completion_date: string | null;
}

export interface Reward {
  id: number;
  name: string;
  carrot_cost: number;
  is_active: boolean;
  image_url: string | null;
  created_at: string;
}

export interface RewardCreate {
  name: string;
  carrot_cost: number;
  is_active?: boolean;
  image_url?: string | null;
}

export interface RewardUpdate {
  name?: string;
  carrot_cost?: number;
  is_active?: boolean;
  image_url?: string | null;
}

/** Product fields extracted from an Amazon product link, with a suggested carrot cost at the current conversion rate. */
export interface RewardImportResult {
  name: string;
  price: number;
  image_url: string | null;
  suggested_carrot_cost: number;
}

export type RedemptionStatus = "pending" | "approved" | "denied";

export interface RedemptionRequest {
  id: number;
  child_id: number;
  reward_id: number | null;
  reward_name: string;
  carrot_cost: number;
  status: RedemptionStatus;
  created_at: string;
  resolved_at: string | null;
}

export interface Goal {
  id: number;
  child_id: number;
  name: string;
  target_dollars: number;
  earned_dollars: number;
  progress_percent: number;
  created_at: string;
  completed_at: string | null;
}

export interface GoalCreate {
  child_id: number;
  name: string;
  target_dollars: number;
}

export interface GoalUpdate {
  name?: string;
  target_dollars?: number;
}

export interface Settings {
  morning_cutoff_hour: number;
  carrots_per_dollar: number;
  morning_reminder_time: string | null;
  evening_reminder_time: string | null;
  morning_escalation_minutes: number;
  evening_escalation_minutes: number;
}

export interface SettingsUpdate {
  morning_cutoff_hour?: number;
  carrots_per_dollar?: number;
  morning_reminder_time?: string | null;
  evening_reminder_time?: string | null;
  morning_escalation_minutes?: number;
  evening_escalation_minutes?: number;
}

export interface AchievementStatus {
  id: number;
  name: string;
  description: string;
  icon: string;
  unlocked: boolean;
  unlocked_at: string | null;
}

/** A one-off chore for a single date; child_id null means every child can complete it. */
export interface BonusChore {
  id: number;
  name: string;
  carrot_value: number;
  chore_date: string;
  child_id: number | null;
  created_at: string;
  completed_child_ids: number[];
}

export interface BonusChoreCreate {
  name: string;
  carrot_value: number;
  chore_date: string;
  child_id: number | null;
}

export interface BonusChoreUpdate {
  name?: string;
  carrot_value?: number;
  chore_date?: string;
  child_id?: number | null;
}

export interface BonusChoreToggleResult {
  action: "created" | "deleted";
  newly_unlocked: UnlockedAchievement[];
}

/** A parent's manual carrot adjustment: positive adds, negative deducts. */
export interface CarrotAdjustment {
  id: number;
  child_id: number;
  amount: number;
  reason: string;
  created_at: string;
}

/** A recorded allowance payout; dollars are fixed at the conversion rate in effect when paid. */
export interface Payout {
  id: number;
  child_id: number;
  carrots: number;
  dollars: number;
  payout_date: string;
  note: string | null;
  created_at: string;
}

export interface PayoutHistory {
  lifetime_carrots: number;
  lifetime_dollars: number;
  payouts: Payout[];
}
