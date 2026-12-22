import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalQueue } from "@/components/ApprovalQueue";
import type { PendingCompletion } from "@/lib/types";

vi.mock("@/lib/api", () => ({
  fetchChildren: vi.fn(),
  fetchPendingCompletions: vi.fn(),
  approveCompletion: vi.fn(),
  rejectCompletion: vi.fn(),
}));

import * as api from "@/lib/api";

const pending: PendingCompletion = {
  id: 7, task_id: 3, task_name: "Clean room", routine: "evening", carrot_value: 3,
  child_id: 2, completion_date: "2026-11-07", completed_at: "",
};

function renderQueue() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ApprovalQueue /></QueryClientProvider>);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.fetchChildren).mockResolvedValue([
    { id: 1, name: "Alice", avatar: "🐰", color: "#F97316", created_at: "" },
    { id: 2, name: "Bob", avatar: "🐻", color: "#7DD3FC", created_at: "" },
  ]);
  vi.mocked(api.fetchPendingCompletions).mockResolvedValue([pending]);
});

describe("ApprovalQueue", () => {
  it("renders nothing when no chores are waiting", async () => {
    vi.mocked(api.fetchPendingCompletions).mockResolvedValue([]);
    renderQueue();
    await waitFor(() => expect(api.fetchPendingCompletions).toHaveBeenCalled());
    expect(screen.queryByText(/Chores to check/)).not.toBeInTheDocument();
  });

  it("groups waiting chores by child with routine, date and carrots", async () => {
    renderQueue();
    expect(await screen.findByText("Clean room")).toBeInTheDocument();
    expect(screen.getByText("🐻 Bob")).toBeInTheDocument();
    expect(screen.queryByText("🐰 Alice")).not.toBeInTheDocument();
    expect(screen.getByText(/2026-11-07/)).toHaveTextContent("🌙 2026-11-07 · 3 🥕");
  });

  it("approves and refetches the queue", async () => {
    vi.mocked(api.approveCompletion).mockResolvedValue({
      completion: { id: 7, task_id: 3, child_id: 2, completion_date: "2026-11-07", status: "approved", completed_at: "" },
      newly_unlocked: [],
    });
    renderQueue();
    await screen.findByText("Clean room");
    vi.mocked(api.fetchPendingCompletions).mockResolvedValue([]);
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(api.approveCompletion).toHaveBeenCalledWith(7);
    await waitFor(() => expect(screen.queryByText("Clean room")).not.toBeInTheDocument());
  });

  it("rejects and shows an error if the chore was already checked", async () => {
    vi.mocked(api.rejectCompletion).mockRejectedValue(new Error("API 409"));
    renderQueue();
    await screen.findByText("Clean room");
    await userEvent.click(screen.getByRole("button", { name: "Not yet" }));
    expect(api.rejectCompletion).toHaveBeenCalledWith(7);
    expect(await screen.findByRole("alert")).toHaveTextContent("already have been checked");
  });
});
