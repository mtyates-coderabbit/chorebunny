import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BonusChoreManager } from "@/components/BonusChoreManager";
import type { BonusChore } from "@/lib/types";

vi.mock("@/lib/api", () => ({
  fetchChildren: vi.fn(),
  fetchBonusChores: vi.fn(),
  createBonusChore: vi.fn(),
  updateBonusChore: vi.fn(),
  deleteBonusChore: vi.fn(),
}));

import * as api from "@/lib/api";

const children = [
  { id: 1, name: "Alice", avatar: "🐰", color: "#F97316", created_at: "" },
  { id: 2, name: "Bob", avatar: "🐻", color: "#7DD3FC", created_at: "" },
];
const open: BonusChore = { id: 1, name: "Wash the car", carrot_value: 3, chore_date: "2026-11-07", child_id: null, created_at: "", completed_child_ids: [] };
const done: BonusChore = { id: 2, name: "Rake leaves", carrot_value: 5, chore_date: "2026-11-01", child_id: 2, created_at: "", completed_child_ids: [2] };

function renderManager() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><BonusChoreManager /></QueryClientProvider>);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.fetchChildren).mockResolvedValue(children);
  vi.mocked(api.fetchBonusChores).mockResolvedValue([open, done]);
});

describe("BonusChoreManager", () => {
  it("creates a bonus chore for a chosen child, date and carrot value", async () => {
    vi.mocked(api.createBonusChore).mockResolvedValue({ ...open, id: 3 });
    renderManager();
    await screen.findByText("Wash the car");
    const form = screen.getByRole("button", { name: "Add bonus chore" }).closest("form")!;
    await userEvent.type(within(form).getByLabelText("Bonus chore name"), "Sweep porch");
    fireEvent.change(within(form).getByLabelText("Bonus chore date"), { target: { value: "2026-11-09" } });
    await userEvent.selectOptions(within(form).getByLabelText("Bonus chore child"), "1");
    await userEvent.selectOptions(within(form).getByLabelText("Bonus chore carrots"), "6");
    await userEvent.click(screen.getByRole("button", { name: "Add bonus chore" }));
    expect(vi.mocked(api.createBonusChore).mock.calls[0][0]).toEqual({
      name: "Sweep porch", chore_date: "2026-11-09", child_id: 1, carrot_value: 6,
    });
    await waitFor(() => expect(within(form).getByLabelText("Bonus chore name")).toHaveValue(""));
  });

  it("lists who a chore is for and who completed it, and keeps completed chores", async () => {
    renderManager();
    expect(await screen.findByText(/2026-11-07 · All children/)).toBeInTheDocument();
    expect(screen.getByText(/2026-11-01 · 🐻 Bob · Done by 🐻/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete Rake leaves" })).toBeDisabled();
    vi.mocked(api.deleteBonusChore).mockResolvedValue(undefined);
    await userEvent.click(screen.getByRole("button", { name: "Delete Wash the car" }));
    expect(vi.mocked(api.deleteBonusChore).mock.calls[0][0]).toBe(1);
  });

  it("edits a chore and can open it to every child", async () => {
    vi.mocked(api.fetchBonusChores).mockResolvedValue([done]);
    vi.mocked(api.updateBonusChore).mockResolvedValue({ ...done, child_id: null });
    renderManager();
    await screen.findByText("Rake leaves");
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    const form = screen.getByRole("button", { name: "Save" }).closest("form")!;
    await userEvent.selectOptions(within(form).getByLabelText("Bonus chore child"), "");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(api.updateBonusChore).toHaveBeenCalledWith(2, {
      name: "Rake leaves", carrot_value: 5, chore_date: "2026-11-01", child_id: null,
    });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument());
  });

  it("shows server errors", async () => {
    vi.mocked(api.createBonusChore).mockRejectedValue(new Error("API 404: Child not found"));
    renderManager();
    await screen.findByText("Wash the car");
    await userEvent.type(screen.getAllByLabelText("Bonus chore name")[0], "Sweep");
    await userEvent.click(screen.getByRole("button", { name: "Add bonus chore" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Child not found");
  });
});
