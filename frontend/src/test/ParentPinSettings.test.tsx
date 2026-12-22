import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ParentPinSettings } from "@/components/ParentPinSettings";
import type { ParentLockStatus } from "@/lib/types";

vi.mock("@/lib/api", async (importOriginal) => ({
  apiErrorStatus: (await importOriginal<typeof import("@/lib/api")>()).apiErrorStatus,
  fetchParentLock: vi.fn(),
  setParentPin: vi.fn(),
  clearParentPin: vi.fn(),
}));

import * as api from "@/lib/api";

const open: ParentLockStatus = { pin_set: false, unlocked: true, unlocked_until: null, locked_until: null };
const set: ParentLockStatus = {
  pin_set: true, unlocked: true, unlocked_until: new Date(Date.now() + 60_000).toISOString(), locked_until: null,
};

function renderSettings() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ParentPinSettings /></QueryClientProvider>);
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("ParentPinSettings", () => {
  it("sets a first PIN without asking for a current one", async () => {
    vi.mocked(api.fetchParentLock).mockResolvedValueOnce(open).mockResolvedValue(set);
    vi.mocked(api.setParentPin).mockResolvedValue({ unlocked_until: set.unlocked_until! });
    renderSettings();
    await userEvent.type(await screen.findByLabelText("PIN"), "2468");
    await userEvent.type(screen.getByLabelText("Confirm PIN"), "2468");
    expect(screen.queryByLabelText("Current PIN")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Set PIN" }));
    expect(api.setParentPin).toHaveBeenCalledWith("2468", undefined);
    expect(await screen.findByText("PIN set. Kid mode is on!")).toBeInTheDocument();
    expect(await screen.findByLabelText("Current PIN")).toBeInTheDocument();
  });

  it("validates length and confirmation before saving", async () => {
    vi.mocked(api.fetchParentLock).mockResolvedValue(open);
    renderSettings();
    await userEvent.type(await screen.findByLabelText("PIN"), "12");
    await userEvent.click(screen.getByRole("button", { name: "Set PIN" }));
    expect(screen.getByRole("alert")).toHaveTextContent("4 to 6 digits");
    await userEvent.type(screen.getByLabelText("PIN"), "34");
    await userEvent.type(screen.getByLabelText("Confirm PIN"), "1235");
    await userEvent.click(screen.getByRole("button", { name: "Set PIN" }));
    expect(screen.getByRole("alert")).toHaveTextContent("don't match");
    expect(api.setParentPin).not.toHaveBeenCalled();
  });

  it("strips non-digits from PIN inputs", async () => {
    vi.mocked(api.fetchParentLock).mockResolvedValue(open);
    renderSettings();
    const input = await screen.findByLabelText("PIN");
    await userEvent.type(input, "1a2b3c4");
    expect(input).toHaveValue("1234");
  });

  it("changes the PIN with the current one and reports a wrong current PIN", async () => {
    vi.mocked(api.fetchParentLock).mockResolvedValue(set);
    vi.mocked(api.setParentPin).mockRejectedValueOnce(new Error("API 403: wrong"));
    renderSettings();
    await userEvent.type(await screen.findByLabelText("Current PIN"), "0000");
    await userEvent.type(screen.getByLabelText("New PIN"), "5678");
    await userEvent.type(screen.getByLabelText("Confirm new PIN"), "5678");
    await userEvent.click(screen.getByRole("button", { name: "Change PIN" }));
    expect(api.setParentPin).toHaveBeenCalledWith("5678", "0000");
    expect(await screen.findByRole("alert")).toHaveTextContent("current PIN is wrong");
  });

  it("removes the PIN using the current PIN", async () => {
    vi.mocked(api.fetchParentLock).mockResolvedValueOnce(set).mockResolvedValue(open);
    vi.mocked(api.clearParentPin).mockResolvedValue(undefined);
    renderSettings();
    await userEvent.click(await screen.findByRole("button", { name: "Remove PIN" }));
    expect(screen.getByRole("alert")).toHaveTextContent("current PIN to remove");
    await userEvent.type(screen.getByLabelText("Current PIN"), "1234");
    await userEvent.click(screen.getByRole("button", { name: "Remove PIN" }));
    expect(api.clearParentPin).toHaveBeenCalledWith("1234");
    expect(await screen.findByText(/PIN removed/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Set PIN" })).toBeInTheDocument();
  });
});
