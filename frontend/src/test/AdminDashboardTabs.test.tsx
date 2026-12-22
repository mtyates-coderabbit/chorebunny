import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminDashboardTabs } from "@/components/AdminDashboardTabs";

vi.mock("@/lib/api", () => ({
  fetchChildren: vi.fn(),
  createChild: vi.fn(),
  updateChild: vi.fn(),
  deleteChild: vi.fn(),
  fetchTasks: vi.fn(),
  createTask: vi.fn(),
  updateTask: vi.fn(),
  deleteTask: vi.fn(),
  reorderTask: vi.fn(),
  setTaskAssignments: vi.fn(),
  fetchRewards: vi.fn(),
  createReward: vi.fn(),
  updateReward: vi.fn(),
  deleteReward: vi.fn(),
  fetchRedemptions: vi.fn(),
  requestRedemption: vi.fn(),
  approveRedemption: vi.fn(),
  denyRedemption: vi.fn(),
  fetchAchievements: vi.fn(),
  fetchSettings: vi.fn(),
  updateSettings: vi.fn(),
}));

import * as api from "@/lib/api";

function renderTabs() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AdminDashboardTabs />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.fetchChildren).mockResolvedValue([]);
  vi.mocked(api.fetchTasks).mockResolvedValue([]);
  vi.mocked(api.fetchRewards).mockResolvedValue([]);
  vi.mocked(api.fetchRedemptions).mockResolvedValue([]);
  vi.mocked(api.fetchAchievements).mockResolvedValue([]);
  vi.mocked(api.fetchSettings).mockResolvedValue({
    morning_cutoff_hour: 12,
    carrots_per_dollar: 15,
    morning_reminder_time: null,
    evening_reminder_time: null,
    morning_escalation_minutes: 15,
    evening_escalation_minutes: 15,
  });
});

describe("AdminDashboardTabs", () => {
  it("shows the Children section by default and switches sections on tab click", async () => {
    renderTabs();

    expect(screen.getByTestId("panel-children")).toBeVisible();
    expect(screen.getByTestId("panel-tasks")).not.toBeVisible();
    expect(screen.getByTestId("panel-rewards")).not.toBeVisible();
    expect(screen.getByTestId("panel-achievements")).not.toBeVisible();

    await userEvent.click(screen.getByRole("tab", { name: "🏆 Achievements" }));

    expect(screen.getByTestId("panel-achievements")).toBeVisible();
    expect(screen.getByTestId("panel-children")).not.toBeVisible();
    expect(screen.getByRole("tab", { name: "🏆 Achievements" })).toHaveAttribute("aria-selected", "true");
  });

  it("renders the achievement catalog alongside unlocked history in the Achievements section", async () => {
    renderTabs();

    await userEvent.click(screen.getByRole("tab", { name: "🏆 Achievements" }));

    expect(await screen.findByText("📖 Achievement catalog")).toBeInTheDocument();
    expect(screen.getByText("🏆 Achievement history")).toBeInTheDocument();
    expect(screen.getByText("First Chore")).toBeInTheDocument();
  });

  it("wraps arrow navigation and keeps only the selected tab in the tab order", async () => {
    const user = userEvent.setup();
    renderTabs();
    const tabs = screen.getAllByRole("tab");
    const children = screen.getByRole("tab", { name: "👧 Children" });
    const tasks = screen.getByRole("tab", { name: "⚙️ Tasks & Routines" });
    const achievements = screen.getByRole("tab", { name: "🏆 Achievements" });
    const tabStops = () => tabs.filter((tab) => tab.tabIndex === 0);

    await user.tab();
    expect(children).toHaveFocus();
    expect(tabStops()).toEqual([children]);

    await user.keyboard("{ArrowLeft}");
    expect(achievements).toHaveFocus();
    expect(achievements).toHaveAttribute("aria-selected", "true");
    expect(tabStops()).toEqual([achievements]);
    expect(screen.getByTestId("panel-achievements")).toBeVisible();

    await user.keyboard("{ArrowRight}");
    expect(children).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(tasks).toHaveFocus();
    expect(tabStops()).toEqual([tasks]);
    expect(screen.getByTestId("panel-tasks")).toBeVisible();

    await user.tab();
    expect(tabs).not.toContain(document.activeElement);
    await user.tab({ shift: true });
    expect(tasks).toHaveFocus();
  });

  it("shows the routine reminders panel only in the Tasks & Routines section", async () => {
    renderTabs();
    const reminders = await screen.findByRole("heading", { name: "🔔 Routine reminders", hidden: true });

    expect(screen.getByTestId("panel-tasks")).toContainElement(reminders);
    expect(reminders).not.toBeVisible();

    await userEvent.click(screen.getByRole("tab", { name: "⚙️ Tasks & Routines" }));
    expect(reminders).toBeVisible();

    for (const tab of ["🎁 Rewards", "🏆 Achievements", "👧 Children"]) {
      await userEvent.click(screen.getByRole("tab", { name: tab }));
      expect(reminders).not.toBeVisible();
    }
  });

  it("preserves unsaved reminder input after switching tabs", async () => {
    renderTabs();

    await userEvent.click(screen.getByRole("tab", { name: "⚙️ Tasks & Routines" }));
    const escalation = await screen.findByLabelText("Morning escalation window (minutes)");
    await userEvent.clear(escalation);
    expect(escalation).toHaveValue(null);

    await userEvent.click(screen.getByRole("tab", { name: "👧 Children" }));
    expect(api.updateSettings).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("tab", { name: "⚙️ Tasks & Routines" }));
    expect(screen.getByLabelText("Morning escalation window (minutes)")).toHaveValue(null);
  });

  it("preserves in-progress form state in a tab after switching away and back", async () => {
    renderTabs();

    await userEvent.click(screen.getByRole("tab", { name: "🎁 Rewards" }));
    const nameInput = await screen.findByPlaceholderText("Reward name");
    await userEvent.type(nameInput, "Movie night");
    expect(nameInput).toHaveValue("Movie night");

    await userEvent.click(screen.getByRole("tab", { name: "👧 Children" }));
    expect(screen.getByTestId("panel-rewards")).not.toBeVisible();

    await userEvent.click(screen.getByRole("tab", { name: "🎁 Rewards" }));
    expect(screen.getByPlaceholderText("Reward name")).toHaveValue("Movie night");
  });
});
