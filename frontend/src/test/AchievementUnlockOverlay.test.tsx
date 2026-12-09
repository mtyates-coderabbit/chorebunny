import "./mockDialog";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { AchievementUnlockOverlay } from "@/components/AchievementUnlockOverlay";
import type { UnlockedAchievement } from "@/lib/types";

// canvas-confetti is not available in jsdom — stub it out
const confetti = Object.assign(vi.fn(), { reset: vi.fn() });
const createConfetti = vi.fn(() => confetti);
vi.mock("canvas-confetti", () => ({ default: { create: createConfetti } }));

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
    expect(screen.getByRole("dialog", { name: "Early Bird" })).toBeInTheDocument();
    expect(screen.getByText(/Completed the morning routine/)).toBeInTheDocument();
  });

  it("fires confetti once through a canvas inside the modal", async () => {
    confetti.mockClear();
    createConfetti.mockClear();
    render(<AchievementUnlockOverlay achievement={ACHIEVEMENT} onDismiss={vi.fn()} />);
    const canvas = screen.getByRole("dialog", { name: "Early Bird" }).querySelector("canvas");
    expect(canvas).toBeInstanceOf(HTMLCanvasElement);
    await vi.waitFor(() => expect(confetti).toHaveBeenCalledOnce());
    expect(createConfetti).toHaveBeenCalledWith(canvas, { resize: true });
  });

  it("calls onDismiss when the button is clicked", async () => {
    const onDismiss = vi.fn();
    render(<AchievementUnlockOverlay achievement={ACHIEVEMENT} onDismiss={onDismiss} />);
    await userEvent.click(screen.getByRole("button", { name: /woohoo/i }));
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("dismisses on a press that starts on the backdrop", () => {
    const onDismiss = vi.fn();
    render(<AchievementUnlockOverlay achievement={ACHIEVEMENT} onDismiss={onDismiss} />);
    fireEvent.mouseDown(screen.getByRole("dialog", { name: "Early Bird" }), { button: 0 });
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("does not dismiss when a drag starts inside the card and ends on the backdrop", async () => {
    const onDismiss = vi.fn();
    render(<AchievementUnlockOverlay achievement={ACHIEVEMENT} onDismiss={onDismiss} />);
    await userEvent.pointer([
      { keys: "[MouseLeft>]", target: screen.getByText("Early Bird") },
      { keys: "[/MouseLeft]", target: screen.getByRole("dialog", { name: "Early Bird" }) },
    ]);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("does not call onDismiss when the card itself is clicked", async () => {
    const onDismiss = vi.fn();
    render(<AchievementUnlockOverlay achievement={ACHIEVEMENT} onDismiss={onDismiss} />);
    await userEvent.click(screen.getByText("Early Bird"));
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
