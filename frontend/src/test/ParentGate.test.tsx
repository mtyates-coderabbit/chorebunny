import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ParentGate } from "@/components/ParentGate";
import type { ParentLockStatus } from "@/lib/types";

vi.mock("@/lib/api", async (importOriginal) => ({
  apiErrorStatus: (await importOriginal<typeof import("@/lib/api")>()).apiErrorStatus,
  fetchParentLock: vi.fn(),
  unlockParent: vi.fn(),
  lockParent: vi.fn(),
}));

import * as api from "@/lib/api";

const open: ParentLockStatus = { pin_set: false, unlocked: true, unlocked_until: null, locked_until: null };
const locked: ParentLockStatus = { pin_set: true, unlocked: false, unlocked_until: null, locked_until: null };
const unlocked: ParentLockStatus = {
  pin_set: true, unlocked: true, unlocked_until: new Date(Date.now() + 20 * 60_000).toISOString(), locked_until: null,
};

function renderGate() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ParentGate><p>Admin stuff</p></ParentGate>
    </QueryClientProvider>,
  );
}

async function enter(digits: string) {
  for (const d of digits) await userEvent.click(screen.getByRole("button", { name: d }));
  await userEvent.click(screen.getByRole("button", { name: "Unlock" }));
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("ParentGate", () => {
  it("renders admin content unchanged when no PIN is set", async () => {
    vi.mocked(api.fetchParentLock).mockResolvedValue(open);
    renderGate();
    expect(await screen.findByText("Admin stuff")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /lock/i })).not.toBeInTheDocument();
    expect(screen.queryByText("Grown-ups only")).not.toBeInTheDocument();
  });

  it("shows the PIN pad instead of admin content when locked", async () => {
    vi.mocked(api.fetchParentLock).mockResolvedValue(locked);
    renderGate();
    expect(await screen.findByText("Grown-ups only")).toBeInTheDocument();
    expect(screen.queryByText("Admin stuff")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unlock" })).toBeDisabled();
  });

  it("unlocks with the right PIN", async () => {
    vi.mocked(api.fetchParentLock).mockResolvedValueOnce(locked).mockResolvedValue(unlocked);
    vi.mocked(api.unlockParent).mockResolvedValue({ unlocked_until: unlocked.unlocked_until! });
    renderGate();
    await screen.findByText("Grown-ups only");
    await enter("1234");
    expect(api.unlockParent).toHaveBeenCalledWith("1234", expect.anything());
    expect(await screen.findByText("Admin stuff")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "🔒 Lock" })).toBeInTheDocument();
  });

  it("shows a friendly error for a wrong PIN and clears the entry", async () => {
    vi.mocked(api.fetchParentLock).mockResolvedValue(locked);
    vi.mocked(api.unlockParent).mockRejectedValue(new Error('API 403: {"detail":"Wrong PIN"}'));
    renderGate();
    await screen.findByText("Grown-ups only");
    await enter("9999");
    expect(await screen.findByRole("alert")).toHaveTextContent("not the right PIN");
    expect(screen.getByRole("status", { name: "0 digits entered" })).toBeInTheDocument();
    expect(screen.queryByText("Admin stuff")).not.toBeInTheDocument();
  });

  it("supports deleting a digit and typing on a keyboard", async () => {
    vi.mocked(api.fetchParentLock).mockResolvedValue(locked);
    vi.mocked(api.unlockParent).mockRejectedValue(new Error("API 403: wrong"));
    renderGate();
    await screen.findByText("Grown-ups only");
    await userEvent.keyboard("12345");
    await userEvent.click(screen.getByRole("button", { name: "Delete digit" }));
    expect(screen.getByRole("status", { name: "4 digits entered" })).toBeInTheDocument();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(api.unlockParent).toHaveBeenCalledWith("1234", expect.anything()));
  });

  it("disables the pad and explains a lockout", async () => {
    const until = new Date(Date.now() + 4.5 * 60_000).toISOString();
    vi.mocked(api.fetchParentLock).mockResolvedValueOnce(locked).mockResolvedValue({ ...locked, locked_until: until });
    vi.mocked(api.unlockParent).mockRejectedValue(new Error("API 429: locked"));
    renderGate();
    await screen.findByText("Grown-ups only");
    await enter("0000");
    expect(await screen.findByText("Too many tries. Try again in 5 minutes.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "1" })).toBeDisabled();
  });

  it("locks again from the Lock button", async () => {
    vi.mocked(api.fetchParentLock).mockResolvedValueOnce(unlocked).mockResolvedValue(locked);
    vi.mocked(api.lockParent).mockResolvedValue(undefined);
    renderGate();
    await userEvent.click(await screen.findByRole("button", { name: "🔒 Lock" }));
    expect(api.lockParent).toHaveBeenCalled();
    expect(await screen.findByText("Grown-ups only")).toBeInTheDocument();
    expect(screen.queryByText("Admin stuff")).not.toBeInTheDocument();
  });
});
