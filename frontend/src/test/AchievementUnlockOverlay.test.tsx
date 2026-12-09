import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { AchievementUnlockOverlay } from "@/components/AchievementUnlockOverlay";
import type { UnlockedAchievement } from "@/lib/types";

// canvas-confetti is not available in jsdom — stub it out
const confetti = vi.fn();
vi.mock("canvas-confetti", () => ({ default: confetti }));

const ACHIEVEMENT: UnlockedAchievement = {
  id: 1,
  name: "Early Bird",
  description: "Completed the morning routine before 8am",
  icon: "🐦",
  unlocked_at: "2026-03-10T07:00:00",
};

describe("AchievementUnlockOverlay", () => {
  it("shows the badge icon and name", () => {
    render(<AchievementUnlockOverlay achievement={ACHIEVEMENT} onDismiss={vi.fn()} />);
    expect(screen.getByText("🐦")).toBeInTheDocument();
    expect(screen.getByText("Early Bird")).toBeInTheDocument();
    expect(screen.getByText(/Completed the morning routine/)).toBeInTheDocument();
  });

  it("fires confetti once on mount", async () => {
    confetti.mockClear();
    render(<AchievementUnlockOverlay achievement={ACHIEVEMENT} onDismiss={vi.fn()} />);
    await vi.waitFor(() => expect(confetti).toHaveBeenCalledOnce());
  });

  it("calls onDismiss when the button is clicked", async () => {
    const onDismiss = vi.fn();
    render(<AchievementUnlockOverlay achievement={ACHIEVEMENT} onDismiss={onDismiss} />);
    await userEvent.click(screen.getByRole("button", { name: /woohoo/i }));
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("calls onDismiss when the backdrop is clicked", async () => {
    const onDismiss = vi.fn();
    const { container } = render(
      <AchievementUnlockOverlay achievement={ACHIEVEMENT} onDismiss={onDismiss} />
    );
    await userEvent.click(container.firstChild as Element);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("does not call onDismiss when the card itself is clicked", async () => {
    const onDismiss = vi.fn();
    render(<AchievementUnlockOverlay achievement={ACHIEVEMENT} onDismiss={onDismiss} />);
    await userEvent.click(screen.getByText("Early Bird"));
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
