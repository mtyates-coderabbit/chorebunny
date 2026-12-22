import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CarrotBank } from "@/components/CarrotBank";

vi.mock("@/lib/api", () => ({
  fetchChildren: vi.fn(),
  fetchBalance: vi.fn(),
  fetchAdjustments: vi.fn(),
  createAdjustment: vi.fn(),
  fetchSettings: vi.fn(),
  fetchPayouts: vi.fn(),
  createPayout: vi.fn(),
}));

import * as api from "@/lib/api";

function renderBank() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><CarrotBank /></QueryClientProvider>);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.fetchChildren).mockResolvedValue([{ id: 1, name: "Alice", avatar: "🐰", color: "#F97316", created_at: "" }]);
  vi.mocked(api.fetchBalance).mockResolvedValue({ child_id: 1, current_balance: 12, lifetime_earned: 20, lifetime_redeemed: 8, dollar_value: 0.8 });
  vi.mocked(api.fetchAdjustments).mockResolvedValue([
    { id: 2, child_id: 1, amount: -3, reason: "Left bike out", created_at: "2026-11-08T10:00:00" },
    { id: 1, child_id: 1, amount: 5, reason: "Helped with groceries", created_at: "2026-11-07T10:00:00" },
  ]);
  vi.mocked(api.fetchSettings).mockResolvedValue({
    morning_cutoff_hour: 12, carrots_per_dollar: 8, morning_reminder_time: null, evening_reminder_time: null,
    morning_escalation_minutes: 15, evening_escalation_minutes: 15,
  });
  vi.mocked(api.fetchPayouts).mockResolvedValue({
    lifetime_carrots: 24, lifetime_dollars: 3,
    payouts: [{ id: 1, child_id: 1, carrots: 24, dollars: 3, payout_date: "2026-11-01", note: "Saturday cash", created_at: "" }],
  });
});

describe("CarrotBank payouts", () => {
  it("shows payout history and lifetime dollars paid", async () => {
    renderBank();
    expect(await screen.findByText("Lifetime paid: $3.00")).toBeInTheDocument();
    const history = screen.getByRole("list", { name: "Payout history for Alice" });
    expect(history).toHaveTextContent("2026-11-01$3.00(24 🥕)Saturday cash");
  });

  it("previews dollars at the current rate and records a payout", async () => {
    vi.mocked(api.createPayout).mockResolvedValue({ id: 2, child_id: 1, carrots: 5, dollars: 0.63, payout_date: "2026-11-08", note: null, created_at: "" });
    renderBank();
    const button = await screen.findByRole("button", { name: "Record payout" });
    expect(button).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Carrots to cash out for Alice"), "5");
    expect(await screen.findByText("= $0.63")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Payout note for Alice"), "Ice cream money");
    await userEvent.click(button);
    expect(api.createPayout).toHaveBeenCalledWith(1, 5, "Ice cream money");
    await waitFor(() => expect(screen.getByLabelText("Carrots to cash out for Alice")).toHaveValue(null));
    expect(api.fetchPayouts).toHaveBeenCalledTimes(2);
  });

  it("explains a payout larger than the balance", async () => {
    vi.mocked(api.createPayout).mockRejectedValue(new Error("API 409: Can't pay out more"));
    renderBank();
    await userEvent.type(await screen.findByLabelText("Carrots to cash out for Alice"), "500");
    await userEvent.click(screen.getByRole("button", { name: "Record payout" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("more carrots than the balance");
  });
});

describe("CarrotBank", () => {
  it("shows each child's balance and recent adjustments", async () => {
    renderBank();
    const card = await screen.findByRole("region", { name: "Alice's carrots" });
    expect(await within(card).findByText("12 🥕 · $0.80")).toBeInTheDocument();
    const history = within(card).getByRole("list", { name: "Recent adjustments for Alice" });
    expect(within(history).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringContaining("-3Left bike out"),
      expect.stringContaining("+5Helped with groceries"),
    ]);
  });

  it.each([["Add", 5], ["Deduct", -5]] as const)("%s sends a signed amount with the reason and clears the form", async (button, amount) => {
    vi.mocked(api.createAdjustment).mockResolvedValue({ id: 3, child_id: 1, amount, reason: "Groceries", created_at: "" });
    renderBank();
    await userEvent.type(await screen.findByLabelText("Carrots to adjust for Alice"), "5");
    await userEvent.type(screen.getByLabelText("Reason for Alice"), "Groceries");
    await userEvent.click(screen.getByRole("button", { name: button }));
    expect(api.createAdjustment).toHaveBeenCalledWith(1, amount, "Groceries");
    await waitFor(() => expect(screen.getByLabelText("Reason for Alice")).toHaveValue(""));
    expect(api.fetchBalance).toHaveBeenCalledTimes(2);
  });

  it("requires a reason and a positive whole number", async () => {
    renderBank();
    await userEvent.type(await screen.findByLabelText("Carrots to adjust for Alice"), "5");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await userEvent.clear(screen.getByLabelText("Carrots to adjust for Alice"));
    await userEvent.type(screen.getByLabelText("Reason for Alice"), "Oops");
    await userEvent.click(screen.getByRole("button", { name: "Deduct" }));
    expect(api.createAdjustment).not.toHaveBeenCalled();
  });

  it("explains a deduction that would go below zero", async () => {
    vi.mocked(api.createAdjustment).mockRejectedValue(new Error("API 409: below zero"));
    renderBank();
    await userEvent.type(await screen.findByLabelText("Carrots to adjust for Alice"), "50");
    await userEvent.type(screen.getByLabelText("Reason for Alice"), "Too much");
    await userEvent.click(screen.getByRole("button", { name: "Deduct" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("below zero");
    expect(screen.getByLabelText("Reason for Alice")).toHaveValue("Too much");
  });
});
