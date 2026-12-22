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
