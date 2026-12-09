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
