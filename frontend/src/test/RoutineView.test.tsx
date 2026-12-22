import "./mockDialog";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RoutineView } from "@/components/RoutineView";
import type { Child, ChildBalance, StreakSummary, Task, ToggleResult } from "@/lib/types";
import { deferred } from "./deferred";

vi.mock("canvas-confetti", () => ({
  default: { create: () => Object.assign(vi.fn(), { reset: vi.fn() }) },
}));

const navigation = vi.hoisted(() => ({
  router: { push: vi.fn() },
  searchParams: new URLSearchParams(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => navigation.router,
  useSearchParams: () => navigation.searchParams,
  usePathname: () => "/morning",
}));

// Mock the API module
vi.mock("@/lib/api", () => ({
  fetchTasks: vi.fn(),
  fetchCompletions: vi.fn(),
  toggleCompletion: vi.fn(),
  fetchChildren: vi.fn().mockResolvedValue([]),
  fetchBalance: vi.fn(),
  fetchStreaks: vi.fn(),
  fetchRewards: vi.fn().mockResolvedValue([]),
  fetchRedemptions: vi.fn().mockResolvedValue([]),
  requestRedemption: vi.fn(),
  fetchGoals: vi.fn().mockResolvedValue([]),
  createGoal: vi.fn(),
  updateGoal: vi.fn(),
  deleteGoal: vi.fn(),
  completeGoal: vi.fn(),
  fetchSettings: vi.fn(),
}));

import * as api from "@/lib/api";

const MORNING_TASKS: Task[] = [
  { id: 1, name: "Brush teeth", description: null, routine: "morning", carrot_value: 1, estimated_minutes: null, is_active: true, sort_order: 0, created_at: "", assigned_child_ids: [] },
  { id: 2, name: "Make your bed", description: null, routine: "morning", carrot_value: 2, estimated_minutes: null, is_active: true, sort_order: 1, created_at: "", assigned_child_ids: [] },
];

const CHILDREN: Child[] = [
  { id: 1, name: "Alice", avatar: "🐰", color: "#F97316", created_at: "" },
  { id: 2, name: "Bob", avatar: "🐻", color: "#7DD3FC", created_at: "" },
];

function wrapper(qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

describe("RoutineView", () => {
  afterEach(() => vi.useRealTimers());

  it.each([0, 23])("uses the local date in the header and query at %i:30", async (hour) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 10, hour, 30));
    vi.mocked(api.fetchCompletions).mockClear();
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await screen.findByText("Brush teeth");
    expect(api.fetchCompletions).toHaveBeenCalledWith("2026-03-10", "morning", undefined);
    expect(screen.getByText(/Today/)).toBeInTheDocument();
  });

  beforeEach(() => {
    vi.resetAllMocks();
    navigation.searchParams = new URLSearchParams();
    vi.mocked(api.fetchChildren).mockResolvedValue([]);
    vi.mocked(api.fetchRewards).mockResolvedValue([]);
    vi.mocked(api.fetchRedemptions).mockResolvedValue([]);
    vi.mocked(api.fetchGoals).mockResolvedValue([]);
    vi.mocked(api.fetchSettings).mockResolvedValue({
      morning_cutoff_hour: 12, carrots_per_dollar: 10, morning_reminder_time: null,
      evening_reminder_time: null, morning_escalation_minutes: 0, evening_escalation_minutes: 0,
    });
    vi.mocked(api.fetchTasks).mockResolvedValue(MORNING_TASKS);
    vi.mocked(api.fetchCompletions).mockResolvedValue([]);
    vi.mocked(api.toggleCompletion).mockResolvedValue({
      action: "created",
      completion: { id: 1, task_id: 1, child_id: null, completion_date: "2026-09-25", completed_at: "" },
      newly_unlocked: [],
    } as ToggleResult);
    vi.mocked(api.fetchBalance).mockResolvedValue({
      child_id: 1, current_balance: 0, lifetime_earned: 0, lifetime_redeemed: 0, dollar_value: 0,
    } as ChildBalance);
    vi.mocked(api.fetchStreaks).mockResolvedValue({
      current_streak: 0, longest_streak: 0, last_completion_date: null,
    } as StreakSummary);
  });

  it("does not render an image from a legacy child color", async () => {
    vi.mocked(api.fetchChildren).mockResolvedValue([
      { ...CHILDREN[0], color: "linear-gradient(red, blue)" },
      CHILDREN[1],
    ]);
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });

    const alice = await screen.findByRole("button", { name: /Alice/ });
    await userEvent.click(alice);
    expect(alice.style.backgroundImage).toBe("");
    expect(alice.style.backgroundColor).toBe("");

    const bob = screen.getByRole("button", { name: /Bob/ });
    await userEvent.click(bob);
    expect(bob).toHaveStyle({ backgroundColor: "rgb(125, 211, 252)" });
  });

  it.each(["", "invalid", "2026-2-03", "2026-02-30", "2025-02-29", "2026-13-01", "2026-00-10", "2026-03-00", "0000-01-01", "2026-03-10T00:00:00", "2026-03-11"])(
    "falls back to today for invalid or future date %j",
    async (date) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(2026, 2, 10, 12));
      navigation.searchParams.set("date", date);
      render(<RoutineView routine="morning" />, { wrapper: wrapper() });
      await screen.findByText("Brush teeth");
      expect(api.fetchCompletions).toHaveBeenCalledWith("2026-03-10", "morning", undefined);
      expect(screen.getByText(/Today/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Next day" })).toBeDisabled();
      expect(screen.getByRole("link", { name: /evening/ })).toHaveAttribute("href", "/evening?date=2026-03-10");
      await userEvent.click(screen.getByText("Brush teeth"));
      expect(api.toggleCompletion).toHaveBeenCalledWith(1, "2026-03-10", undefined);
    }
  );

  it.each(["morning", "evening"] as const)("preserves a valid leap day when switching from %s or navigating days", async (routine) => {
    navigation.searchParams.set("date", "2024-02-29");
    render(<RoutineView routine={routine} />, { wrapper: wrapper() });
    await screen.findByText("Brush teeth");
    expect(api.fetchCompletions).toHaveBeenCalledWith("2024-02-29", routine, undefined);
    expect(screen.getByText(/Thu, Feb 29/)).toBeInTheDocument();
    const other = routine === "morning" ? "evening" : "morning";
    expect(screen.getByRole("link", { name: new RegExp(other) })).toHaveAttribute("href", `/${other}?date=2024-02-29`);
    await userEvent.click(screen.getByRole("button", { name: "Previous day" }));
    expect(navigation.router.push).toHaveBeenLastCalledWith(`/${routine}?date=2024-02-28`);
    await userEvent.click(screen.getByRole("button", { name: "Next day" }));
    expect(navigation.router.push).toHaveBeenLastCalledWith(`/${routine}?date=2024-03-01`);
  });

  it("opens the native date picker from the date label, capped at today", async () => {
    navigation.searchParams.delete("date");
    const showPicker = vi.fn();
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await screen.findByText("Brush teeth");
    const input = screen.getByLabelText<HTMLInputElement>("Choose date");
    Object.defineProperty(input, "showPicker", { value: showPicker });
    await userEvent.click(screen.getByRole("button", { name: "Today · 0/2 done Choose date" }));
    expect(showPicker).toHaveBeenCalledOnce();
    expect(input.max).toBe(input.value);
  });

  it.each(["unavailable", "unsupported"])("focuses the usable date input when showPicker is %s", async (support) => {
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await screen.findByText("Brush teeth");
    const input = screen.getByLabelText<HTMLInputElement>("Choose date");
    Object.defineProperty(input, "showPicker", {
      value: support === "unavailable" ? undefined : () => {
        throw new DOMException("Picker unavailable", "NotSupportedError");
      },
    });

    await userEvent.click(screen.getByRole("button", { name: "Today · 0/2 done Choose date" }));
    expect(input).toHaveFocus();
    expect(input).toBeVisible();
    fireEvent.change(input, { target: { value: "2024-02-20" } });
    expect(navigation.router.push).toHaveBeenLastCalledWith("/morning?date=2024-02-20");
  });

  it("allows direct keyboard and touch access to the date input", async () => {
    const user = userEvent.setup();
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await screen.findByText("Brush teeth");
    const input = screen.getByLabelText("Choose date");

    screen.getByRole("button", { name: "Today · 0/2 done Choose date" }).focus();
    await user.tab();
    expect(input).toHaveFocus();

    input.blur();
    await user.pointer([
      { keys: "[TouchA>]", target: input },
      { keys: "[/TouchA]" },
    ]);
    expect(input).toHaveFocus();
  });

  it.each([
    { date: "2026-03-09", shouldNavigate: true },
    { date: "2026-03-10", shouldNavigate: true },
    { date: "2026-03-11", shouldNavigate: false },
    { date: "", shouldNavigate: false },
  ])("handles picker date '$date' (navigate: $shouldNavigate)", async ({ date, shouldNavigate }) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 10, 12));
    navigation.searchParams.set("date", "2024-02-20");
    render(<RoutineView routine="evening" />, { wrapper: wrapper() });
    await screen.findByText("Brush teeth");
    const input = screen.getByLabelText<HTMLInputElement>("Choose date");
    fireEvent.change(input, { target: { value: date } });
    if (shouldNavigate) {
      expect(navigation.router.push).toHaveBeenCalledExactlyOnceWith(`/evening?date=${date}`);
    } else {
      expect(navigation.router.push).not.toHaveBeenCalled();
    }
  });

  it("can celebrate the final task after navigating to another date", async () => {
    navigation.searchParams.set("date", "2026-03-09");
    vi.mocked(api.fetchCompletions).mockImplementation(async (date) => [
      { id: 1, task_id: 1, child_id: null, completion_date: date, completed_at: "" },
    ]);
    const { rerender } = render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await screen.findByText(/1\/2 done/);
    await userEvent.click(screen.getByText("Make your bed"));
    await screen.findByText("Amazing job!");

    navigation.searchParams.set("date", "2026-03-08");
    rerender(<RoutineView routine="morning" />);
    expect(screen.queryByText("Amazing job!")).not.toBeInTheDocument();
    await screen.findByText(/1\/2 done/);
    await userEvent.click(screen.getByText("Make your bed"));
    await screen.findByText("Amazing job!");
    expect(api.toggleCompletion).toHaveBeenLastCalledWith(2, "2026-03-08", undefined);

    await userEvent.click(screen.getByRole("button", { name: /Woohoo/ }));
    await userEvent.click(screen.getByText("Make your bed"));
    await waitFor(() => expect(api.toggleCompletion).toHaveBeenCalledTimes(3));
    expect(screen.queryByText("Amazing job!")).not.toBeInTheDocument();
  });

  it("shows the shared navigation with Routines current alongside the routine toggle", async () => {
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await screen.findByText("Brush teeth");
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: "Routines" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/tasks");
    expect(screen.getByRole("link", { name: /Switch to evening/ })).toHaveAttribute("href", expect.stringMatching(/^\/evening\?date=/));
  });

  it("gives the previous and next day buttons a visible 44px touch target", async () => {
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await screen.findByText("Brush teeth");
    for (const name of ["Previous day", "Next day"]) {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveClass("min-w-11", "min-h-11", "bg-white", "text-orange-500");
    }
  });

  it("renders the routine heading", async () => {
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await screen.findByText(/morning routine/i);
  });

  it("renders all tasks fetched from the API", async () => {
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await screen.findByText("Brush teeth");
    expect(screen.getByText("Make your bed")).toBeInTheDocument();
  });

  it("shows 0/N done initially", async () => {
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await screen.findByText(/0\/2 done/);
  });

  it("calls toggleCompletion when a task card is clicked", async () => {
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await screen.findByText("Brush teeth");
    await userEvent.click(screen.getByText("Brush teeth").closest("button")!);
    expect(api.toggleCompletion).toHaveBeenCalledWith(1, expect.any(String), undefined);
  });

  it("shows celebration overlay when all tasks are completed sequentially", async () => {
    // First click: 1 of 2 done — no celebration yet
    vi.mocked(api.fetchCompletions)
      .mockResolvedValueOnce([]) // initial load
      .mockResolvedValueOnce([{ id: 1, task_id: 1, child_id: null, completion_date: "2026-09-25", completed_at: "" }]) // after first toggle
      .mockResolvedValue([
        { id: 1, task_id: 1, child_id: null, completion_date: "2026-09-25", completed_at: "" },
        { id: 2, task_id: 2, child_id: null, completion_date: "2026-09-25", completed_at: "" },
      ]); // after second toggle

    vi.mocked(api.toggleCompletion)
      .mockResolvedValueOnce({ action: "created", completion: { id: 1, task_id: 1, child_id: null, completion_date: "2026-09-25", completed_at: "" }, newly_unlocked: [] })
      .mockResolvedValueOnce({ action: "created", completion: { id: 2, task_id: 2, child_id: null, completion_date: "2026-09-25", completed_at: "" }, newly_unlocked: [] });

    render(<RoutineView routine="morning" />, { wrapper: wrapper() });

    await screen.findByText("Brush teeth");
    await userEvent.click(screen.getByText("Brush teeth").closest("button")!);

    await screen.findByText("Make your bed");
    await userEvent.click(screen.getByText("Make your bed").closest("button")!);

    await waitFor(() => {
      expect(screen.queryByText("Amazing job!")).toBeInTheDocument();
    });
  });

  it("shows a single newly unlocked achievement overlay after a toggle", async () => {
    vi.mocked(api.toggleCompletion).mockResolvedValueOnce({
      action: "created",
      completion: { id: 1, task_id: 1, child_id: null, completion_date: "2026-09-25", completed_at: "" },
      newly_unlocked: [
        { id: 1, name: "Early Bird", description: "Completed before 8am", icon: "🐦", unlocked_at: "" },
      ],
    });
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await screen.findByText("Brush teeth");
    await userEvent.click(screen.getByText("Brush teeth").closest("button")!);
    expect(await screen.findByText("Early Bird")).toBeInTheDocument();
    expect(screen.getByText("🐦")).toBeInTheDocument();
  });

  it("queues multiple simultaneous unlocks and shows them one at a time, advancing on dismiss", async () => {
    vi.mocked(api.toggleCompletion).mockResolvedValueOnce({
      action: "created",
      completion: { id: 1, task_id: 1, child_id: null, completion_date: "2026-09-25", completed_at: "" },
      newly_unlocked: [
        { id: 1, name: "Early Bird", description: "Completed before 8am", icon: "🐦", unlocked_at: "" },
        { id: 2, name: "Streak Star", description: "5-day streak", icon: "⭐", unlocked_at: "" },
      ],
    });
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await screen.findByText("Brush teeth");
    await userEvent.click(screen.getByText("Brush teeth").closest("button")!);

    expect(await screen.findByText("Early Bird")).toBeInTheDocument();
    expect(screen.queryByText("Streak Star")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /woohoo/i }));
    expect(await screen.findByText("Streak Star")).toBeInTheDocument();
    expect(screen.queryByText("Early Bird")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /woohoo/i }));
    expect(screen.queryByText("Streak Star")).not.toBeInTheDocument();
  });

  it("shows the achievement before the final-task celebration and restores focus after dismissal", async () => {
    vi.mocked(api.fetchTasks).mockResolvedValue([MORNING_TASKS[0]]);
    const result = deferred<ToggleResult>();
    vi.mocked(api.toggleCompletion).mockReturnValueOnce(result.promise);
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    const task = (await screen.findByText("Brush teeth")).closest("button")!;
    await userEvent.click(task);
    await waitFor(() => expect(task).toBeDisabled());
    task.blur();
    await act(async () => result.resolve({
      action: "created",
      completion: { id: 1, task_id: 1, child_id: null, completion_date: "", completed_at: "" },
      newly_unlocked: [
        { id: 1, name: "Early Bird", description: "", icon: "🐦", unlocked_at: "" },
      ],
    }));

    const achievement = await screen.findByRole("dialog", { name: "Early Bird" });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /woohoo/i })).toHaveFocus();
    // The browser dispatches a cancel event when Escape is pressed.
    fireEvent(achievement, new Event("cancel", { cancelable: true }));
    expect(screen.getByRole("dialog", { name: "Amazing job!" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /woohoo/i }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(task).toHaveFocus();
  });

  it("updates historical completion without showing or queuing its unlock", async () => {
    const date = "2026-03-09";
    navigation.searchParams.set("date", date);
    const completion = { id: 1, task_id: 1, child_id: null, completion_date: date, completed_at: "" };
    vi.mocked(api.fetchCompletions).mockResolvedValueOnce([]).mockResolvedValueOnce([completion]);
    vi.mocked(api.toggleCompletion).mockResolvedValueOnce({
      action: "created",
      completion,
      newly_unlocked: [
        { id: 1, name: "Early Bird", description: "", icon: "🐦", unlocked_at: "" },
      ],
    });

    const { rerender } = render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await userEvent.click(await screen.findByText("Brush teeth"));
    await screen.findByText(/1\/2 done/);
    expect(api.toggleCompletion).toHaveBeenCalledWith(1, date, undefined);
    expect(screen.queryByRole("dialog", { name: "Early Bird" })).not.toBeInTheDocument();

    navigation.searchParams.delete("date");
    rerender(<RoutineView routine="morning" />);
    await screen.findByText(/Today · 0\/2 done/);
    expect(screen.queryByRole("dialog", { name: "Early Bird" })).not.toBeInTheDocument();
  });

  it("does not show a late achievement from the previously selected child", async () => {
    vi.mocked(api.fetchChildren).mockResolvedValue(CHILDREN);
    const result = deferred<ToggleResult>();
    vi.mocked(api.toggleCompletion).mockReturnValueOnce(result.promise);
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });

    await userEvent.click(await screen.findByRole("button", { name: /Alice/ }));
    await userEvent.click(await screen.findByRole("button", { name: /Brush teeth/ }));
    expect(api.toggleCompletion).toHaveBeenCalledWith(1, expect.any(String), 1);
    await userEvent.click(screen.getByRole("button", { name: /Bob/ }));
    await waitFor(() => expect(api.fetchCompletions).toHaveBeenCalledWith(expect.any(String), "morning", 2));
    await act(async () => result.resolve({
      action: "created",
      completion: { id: 1, task_id: 1, child_id: 1, completion_date: "", completed_at: "" },
      newly_unlocked: [
        { id: 1, name: "Early Bird", description: "", icon: "🐦", unlocked_at: "" },
      ],
    }));

    await waitFor(() => expect(screen.getByRole("button", { name: /Brush teeth/ })).toBeEnabled());
    expect(screen.queryByRole("dialog", { name: "Early Bird" })).not.toBeInTheDocument();
  });

  it("does not replay an already-dismissed unlock on remount or re-render", async () => {
    vi.mocked(api.toggleCompletion).mockResolvedValueOnce({
      action: "created",
      completion: { id: 1, task_id: 1, child_id: null, completion_date: "2026-09-25", completed_at: "" },
      newly_unlocked: [
        { id: 1, name: "Early Bird", description: "Completed before 8am", icon: "🐦", unlocked_at: "" },
      ],
    });
    const { rerender } = render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await screen.findByText("Brush teeth");
    await userEvent.click(screen.getByText("Brush teeth").closest("button")!);
    expect(await screen.findByText("Early Bird")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /woohoo/i }));
    expect(screen.queryByText("Early Bird")).not.toBeInTheDocument();

    rerender(<RoutineView routine="morning" />);
    expect(screen.queryByText("Early Bird")).not.toBeInTheDocument();
  });

  it("waits for children before showing tasks or fetching completions", async () => {
    const children = deferred<Child[]>();
    vi.mocked(api.fetchChildren).mockReturnValue(children.promise);
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await waitFor(() => expect(api.fetchTasks).toHaveBeenCalled());
    expect(screen.getByText("Loading...")).toBeInTheDocument();
    expect(screen.queryByText("Brush teeth")).not.toBeInTheDocument();
    expect(screen.queryByText(/done/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Rabbit mascot/)).not.toBeInTheDocument();
    expect(screen.queryByText(/carrots earned/)).not.toBeInTheDocument();
    expect(api.fetchCompletions).not.toHaveBeenCalled();

    await act(async () => children.resolve([]));
    await screen.findByText("Brush teeth");
    expect(api.fetchCompletions).toHaveBeenCalledWith(expect.any(String), "morning", undefined);
    expect(screen.getByText(/0\/2 done/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Rabbit mascot/)).toBeInTheDocument();
    expect(screen.getByText("0 / 3 carrots earned")).toBeInTheDocument();
  });

  it.each([{ children: [] }, { children: CHILDREN }])("blocks tasks on a children error and recovers after retry ($children)", async ({ children }) => {
    vi.mocked(api.fetchChildren)
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValue(children);
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load children");
    expect(screen.queryByText("Brush teeth")).not.toBeInTheDocument();
    expect(screen.queryByText(/done/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Rabbit mascot/)).not.toBeInTheDocument();
    expect(screen.queryByText(/carrots earned/)).not.toBeInTheDocument();
    expect(api.fetchCompletions).not.toHaveBeenCalled();
    expect(api.toggleCompletion).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    if (children.length > 0) {
      await screen.findByText("Select a child to start");
      expect(screen.queryByText("Brush teeth")).not.toBeInTheDocument();
      expect(api.fetchCompletions).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole("button", { name: /Alice/ }));
    }
    await screen.findByText("Brush teeth");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(api.fetchCompletions).toHaveBeenCalledWith(expect.any(String), "morning", children[0]?.id);
  });

  it("hides cached progress until selection and loads completions for each selected child", async () => {
    navigation.searchParams.set("date", "2026-03-09");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(["completions", "2026-03-09", "morning", null], [
      { id: 1, task_id: 1, child_id: null, completion_date: "2026-03-09", completed_at: "" },
    ]);
    vi.mocked(api.fetchChildren).mockResolvedValue(CHILDREN);
    const completions = deferred<Awaited<ReturnType<typeof api.fetchCompletions>>>();
    vi.mocked(api.fetchCompletions).mockReturnValueOnce(completions.promise);
    render(<RoutineView routine="morning" />, { wrapper: wrapper(qc) });
    await screen.findByText("Select a child to start");
    expect(screen.queryByText("Brush teeth")).not.toBeInTheDocument();
    expect(screen.queryByText(/done/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Rabbit mascot/)).not.toBeInTheDocument();
    expect(screen.queryByText(/carrots earned/)).not.toBeInTheDocument();
    expect(api.fetchCompletions).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: /Alice/ }));
    await waitFor(() => expect(api.fetchCompletions).toHaveBeenCalledWith("2026-03-09", "morning", 1));
    expect(screen.getByText("Loading...")).toBeInTheDocument();
    expect(screen.queryByText("Brush teeth")).not.toBeInTheDocument();
    await act(async () => completions.resolve([]));
    await screen.findByText("Brush teeth");
    expect(screen.getByText(/0\/2 done/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Rabbit mascot/)).toBeInTheDocument();
    expect(screen.getByText("0 / 3 carrots earned")).toBeInTheDocument();
    await userEvent.click(screen.getByText("Brush teeth"));
    expect(api.toggleCompletion).toHaveBeenLastCalledWith(1, "2026-03-09", 1);

    await userEvent.click(screen.getByRole("button", { name: /Bob/ }));
    await waitFor(() => expect(api.fetchCompletions).toHaveBeenCalledWith("2026-03-09", "morning", 2));
    await screen.findByText("Brush teeth");
    await userEvent.click(screen.getByText("Brush teeth"));
    expect(api.toggleCompletion).toHaveBeenLastCalledWith(1, "2026-03-09", 2);
  });

  it("shows the selected child's carrot balance and refreshes it after a toggle", async () => {
    vi.mocked(api.fetchChildren).mockResolvedValue(CHILDREN);
    vi.mocked(api.fetchBalance).mockResolvedValue({
      child_id: 1, current_balance: 12, lifetime_earned: 12, lifetime_redeemed: 0, dollar_value: 0.8,
    } as ChildBalance);
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await screen.findByText("Select a child to start");
    expect(screen.queryByText(/saved/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Alice/ }));
    await screen.findByText("Brush teeth");
    expect(api.fetchBalance).toHaveBeenCalledWith(1);
    expect(await screen.findByText(/12 🥕 saved = \$0\.80/)).toBeInTheDocument();

    vi.mocked(api.fetchBalance).mockResolvedValue({
      child_id: 1, current_balance: 13, lifetime_earned: 13, lifetime_redeemed: 0, dollar_value: 0.87,
    } as ChildBalance);
    await userEvent.click(screen.getByText("Brush teeth"));
    expect(await screen.findByText(/13 🥕 saved = \$0\.87/)).toBeInTheDocument();
  });

  it("does not show a carrot balance in household view with no child selected", async () => {
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await screen.findByText("Brush teeth");
    expect(api.fetchBalance).not.toHaveBeenCalled();
    expect(screen.queryByText(/saved/)).not.toBeInTheDocument();
  });

  it("encourages starting a streak before a child is selected, then shows the real streak after", async () => {
    vi.mocked(api.fetchChildren).mockResolvedValue(CHILDREN);
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await screen.findByText("Select a child to start");
    expect(screen.getByText("🔥 Start a streak today!")).toBeInTheDocument();
    expect(screen.queryByText(/0-day streak/)).not.toBeInTheDocument();
    expect(api.fetchStreaks).not.toHaveBeenCalled();

    vi.mocked(api.fetchStreaks).mockResolvedValue({
      current_streak: 4, longest_streak: 9, last_completion_date: "2026-03-09",
    } as StreakSummary);
    await userEvent.click(screen.getByRole("button", { name: /Alice/ }));
    await screen.findByText("Brush teeth");
    expect(api.fetchStreaks).toHaveBeenCalledWith("morning", 1);
    expect(await screen.findByText(/4-day streak/)).toBeInTheDocument();

    vi.mocked(api.fetchStreaks).mockResolvedValue({
      current_streak: 5, longest_streak: 9, last_completion_date: "2026-03-10",
    } as StreakSummary);
    await userEvent.click(screen.getByText("Brush teeth"));
    expect(await screen.findByText(/5-day streak/)).toBeInTheDocument();
  });

  it("shows an unavailable streak on failure and preserves a successful zero when switching children", async () => {
    vi.mocked(api.fetchChildren).mockResolvedValue(CHILDREN);
    vi.mocked(api.fetchStreaks).mockRejectedValueOnce(new Error("Request failed"));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<RoutineView routine="morning" />, { wrapper: wrapper(qc) });
    await userEvent.click(await screen.findByRole("button", { name: /Alice/ }));

    expect(await screen.findByText("Streak unavailable")).toBeInTheDocument();
    expect(screen.queryByText(/Start a streak today/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Bob/ }));
    await waitFor(() => expect(qc.getQueryState(["streaks", "morning", 2])?.status).toBe("success"));
    expect(await screen.findByText("🔥 Start a streak today!")).toBeInTheDocument();
    expect(screen.queryByText(/0-day streak/)).not.toBeInTheDocument();
    expect(screen.queryByText("Streak unavailable")).not.toBeInTheDocument();
  });

  it("shows an unavailable streak when a refresh fails with cached data", async () => {
    vi.mocked(api.fetchChildren).mockResolvedValue(CHILDREN);
    vi.mocked(api.fetchStreaks).mockResolvedValueOnce({
      current_streak: 4, longest_streak: 9, last_completion_date: "2026-03-09",
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<RoutineView routine="morning" />, { wrapper: wrapper(qc) });
    await userEvent.click(await screen.findByRole("button", { name: /Alice/ }));
    await screen.findByText(/4-day streak/);

    vi.mocked(api.fetchStreaks).mockRejectedValue(new Error("Request failed"));
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ["streaks"] });
    });

    expect(await screen.findByText("Streak unavailable")).toBeInTheDocument();
    expect(screen.queryByText(/4-day streak/)).not.toBeInTheDocument();
  });

  it("does not show a streak badge when the household has no children configured", async () => {
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await screen.findByText("Brush teeth");
    expect(screen.queryByText(/streak/)).not.toBeInTheDocument();
    expect(api.fetchStreaks).not.toHaveBeenCalled();
  });

  it.each(["failed", "pending"])("resets a child's %s reward request when switching children", async (state) => {
    vi.mocked(api.fetchChildren).mockResolvedValue(CHILDREN);
    vi.mocked(api.fetchRewards).mockResolvedValue([
      { id: 1, name: "Ice cream", carrot_cost: 10, is_active: true, image_url: null, created_at: "" },
    ]);
    vi.mocked(api.fetchBalance).mockImplementation(async (childId) => ({
      child_id: childId, current_balance: 50, lifetime_earned: 50, lifetime_redeemed: 0, dollar_value: 0,
    }));
    const result = deferred<Awaited<ReturnType<typeof api.requestRedemption>>>();
    if (state === "failed") vi.mocked(api.requestRedemption).mockRejectedValueOnce(new Error("Request failed"));
    else vi.mocked(api.requestRedemption).mockReturnValueOnce(result.promise);
    vi.mocked(api.requestRedemption).mockResolvedValue({
      id: 1, child_id: 2, reward_id: 1, reward_name: "Ice cream", carrot_cost: 10,
      status: "pending", created_at: "", resolved_at: null,
    });
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await userEvent.click(await screen.findByRole("button", { name: /Alice/ }));
    const ask = await screen.findByRole("button", { name: "Ask for Ice cream" });
    await waitFor(() => expect(ask).toBeEnabled());
    await userEvent.click(ask);
    expect(api.requestRedemption).toHaveBeenCalledWith(1, 1);
    if (state === "failed") await screen.findByRole("alert");
    else await waitFor(() => expect(ask).toBeDisabled());

    await userEvent.click(screen.getByRole("button", { name: /Bob/ }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    const nextAsk = screen.getByRole("button", { name: "Ask for Ice cream" });
    await waitFor(() => expect(nextAsk).toBeEnabled());
    if (state === "pending") {
      await act(async () => result.reject(new Error("Alice's request failed")));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    }
    await userEvent.click(nextAsk);
    expect(api.requestRedemption).toHaveBeenLastCalledWith(2, 1);
  });

  it.each(["morning", "evening"] as const)("auto-selects the only child on the %s routine", async (routine) => {
    vi.mocked(api.fetchChildren).mockResolvedValue([CHILDREN[0]]);
    render(<RoutineView routine={routine} />, { wrapper: wrapper() });
    await screen.findByText("Brush teeth");
    expect(screen.queryByText("Select a child to start")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Alice/, pressed: true })).toBeInTheDocument();
    expect(api.fetchCompletions).toHaveBeenCalledWith(expect.any(String), routine, 1);
  });

  it.each(["morning", "evening"] as const)("asks for a child on the %s routine when several exist and none is remembered", async (routine) => {
    vi.mocked(api.fetchChildren).mockResolvedValue(CHILDREN);
    render(<RoutineView routine={routine} />, { wrapper: wrapper() });
    expect(await screen.findByText("Select a child to start")).toBeInTheDocument();
    expect(screen.queryByText("Brush teeth")).not.toBeInTheDocument();
    expect(api.fetchCompletions).not.toHaveBeenCalled();
  });

  it.each(["morning", "evening"] as const)("shows household tasks on the %s routine when there are no children", async (routine) => {
    render(<RoutineView routine={routine} />, { wrapper: wrapper() });
    await screen.findByText("Brush teeth");
    expect(screen.queryByText("Select a child to start")).not.toBeInTheDocument();
    expect(api.fetchCompletions).toHaveBeenCalledWith(expect.any(String), routine, undefined);
  });

  it("remembers the selected child across a remount and when switching routines", async () => {
    vi.mocked(api.fetchChildren).mockResolvedValue(CHILDREN);
    const first = render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await userEvent.click(await screen.findByRole("button", { name: /Bob/ }));
    await screen.findByText("Brush teeth");
    first.unmount();

    vi.mocked(api.fetchCompletions).mockClear();
    render(<RoutineView routine="evening" />, { wrapper: wrapper() });
    await screen.findByText("Brush teeth");
    expect(screen.getByRole("button", { name: /Bob/, pressed: true })).toBeInTheDocument();
    expect(api.fetchCompletions).toHaveBeenCalledWith(expect.any(String), "evening", 2);
    expect(api.fetchCompletions).not.toHaveBeenCalledWith(expect.any(String), "evening", undefined);
  });

  it("shows a newly unlocked achievement for a remembered child restored on load", async () => {
    localStorage.setItem("chorebunny:selectedChildId", "1");
    vi.mocked(api.fetchChildren).mockResolvedValue(CHILDREN);
    vi.mocked(api.toggleCompletion).mockResolvedValue({
      action: "created",
      completion: { id: 1, task_id: 1, child_id: 1, completion_date: "", completed_at: "" },
      newly_unlocked: [{ id: 1, name: "First Hop", description: "First task", icon: "🐇", unlocked_at: "" }],
    } as ToggleResult);
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    await userEvent.click(await screen.findByText("Brush teeth"));
    expect(await screen.findByText("First Hop")).toBeInTheDocument();
  });

  it("asks for a new choice when the remembered child was deleted", async () => {
    localStorage.setItem("chorebunny:selectedChildId", "99");
    vi.mocked(api.fetchChildren).mockResolvedValue(CHILDREN);
    render(<RoutineView routine="morning" />, { wrapper: wrapper() });
    expect(await screen.findByText("Select a child to start")).toBeInTheDocument();
    await waitFor(() => expect(localStorage.getItem("chorebunny:selectedChildId")).toBeNull());
  });

  it("renders evening heading for evening routine", async () => {
    vi.mocked(api.fetchTasks).mockResolvedValue([]);
    vi.mocked(api.fetchCompletions).mockResolvedValue([]);
    render(<RoutineView routine="evening" />, { wrapper: wrapper() });
    expect(await screen.findByRole("heading", { name: /evening routine/i })).toBeInTheDocument();
  });
});
