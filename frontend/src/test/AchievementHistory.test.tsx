import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { AchievementHistory } from "@/components/AchievementHistory";
import type { AchievementStatus, Child } from "@/lib/types";

vi.mock("@/lib/api", () => ({
  fetchChildren: vi.fn(),
  fetchAchievements: vi.fn(),
}));

import * as api from "@/lib/api";

const CHILDREN: Child[] = [
  { id: 1, name: "Alice", avatar: "🐰", color: "#F97316", created_at: "" },
  { id: 2, name: "Bob", avatar: "🐻", color: "#7DD3FC", created_at: "" },
];

const badge = (overrides: Partial<AchievementStatus> = {}): AchievementStatus => ({
  id: 1,
  name: "First Chore",
  description: "Complete your first chore.",
  icon: "🥕",
  unlocked: false,
  unlocked_at: null,
  ...overrides,
});

function renderView() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AchievementHistory />
    </QueryClientProvider>
  );
}

describe("AchievementHistory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.fetchChildren).mockResolvedValue([]);
    vi.mocked(api.fetchAchievements).mockResolvedValue([]);
  });

  it("shows a child loading error when the children request fails", async () => {
    vi.mocked(api.fetchChildren).mockRejectedValueOnce(new Error("Request failed"));
    renderView();

    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load children.");
    expect(screen.queryByText("Add a child to see their achievement history.")).not.toBeInTheDocument();
  });

  it("invites parents to add a child when there are no children", async () => {
    renderView();

    expect(await screen.findByText("Add a child to see their achievement history.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("renders unlocked achievements sorted most recent first", async () => {
    vi.mocked(api.fetchChildren).mockResolvedValue([CHILDREN[0]]);
    vi.mocked(api.fetchAchievements).mockResolvedValue([
      badge({ id: 1, name: "First Chore", unlocked: true, unlocked_at: "2026-01-10T12:00:00" }),
      badge({ id: 2, name: "Week Streak", unlocked: true, unlocked_at: "2026-03-10T12:00:00" }),
      badge({ id: 3, name: "Early Bird", unlocked: true, unlocked_at: "2026-02-10T12:00:00" }),
    ]);
    renderView();

    const names = (await screen.findAllByText(/First Chore|Week Streak|Early Bird/)).map((el) => el.textContent);
    expect(names).toEqual(["Week Streak", "Early Bird", "First Chore"]);
    expect(screen.getByText("Mar 10, 2026")).toBeInTheDocument();
    expect(screen.getByText("Feb 10, 2026")).toBeInTheDocument();
    expect(screen.getByText("Jan 10, 2026")).toBeInTheDocument();
  });

  it("excludes locked achievements", async () => {
    vi.mocked(api.fetchChildren).mockResolvedValue([CHILDREN[0]]);
    vi.mocked(api.fetchAchievements).mockResolvedValue([
      badge({ id: 1, name: "First Chore", unlocked: true, unlocked_at: "2026-01-10T12:00:00" }),
      badge({ id: 2, name: "Week Streak", unlocked: false, unlocked_at: null }),
    ]);
    renderView();

    await screen.findByText("First Chore");
    expect(screen.queryByText("Week Streak")).not.toBeInTheDocument();
  });

  it("shows an empty state for a child with no unlocked achievements", async () => {
    vi.mocked(api.fetchChildren).mockResolvedValue([CHILDREN[0]]);
    vi.mocked(api.fetchAchievements).mockResolvedValue([badge({ unlocked: false, unlocked_at: null })]);
    renderView();

    expect(await screen.findByText("No achievements yet")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("renders a separate section per child", async () => {
    vi.mocked(api.fetchChildren).mockResolvedValue(CHILDREN);
    vi.mocked(api.fetchAchievements).mockImplementation((childId: number) =>
      Promise.resolve(
        childId === 1
          ? [badge({ id: 1, name: "First Chore", unlocked: true, unlocked_at: "2026-01-10T12:00:00" })]
          : []
      )
    );
    renderView();

    expect(await screen.findByText("First Chore")).toBeInTheDocument();
    const bobHeading = await screen.findByText(/Bob/, { selector: "h3" });
    const bobSection = bobHeading.closest("div") as HTMLElement;
    expect(within(bobSection).getByText("No achievements yet")).toBeInTheDocument();

    expect(api.fetchAchievements).toHaveBeenCalledWith(1);
    expect(api.fetchAchievements).toHaveBeenCalledWith(2);
  });
});
