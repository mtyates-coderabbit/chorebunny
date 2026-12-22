import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReminderSettings } from "@/components/ReminderSettings";
import type { Settings } from "@/lib/types";

vi.mock("@/lib/api", () => ({
  fetchSettings: vi.fn(),
  updateSettings: vi.fn(),
  fetchVapidPublicKey: vi.fn(),
  savePushSubscription: vi.fn(),
  deletePushSubscription: vi.fn(),
}));

import * as api from "@/lib/api";

const baseSettings: Settings = {
  morning_cutoff_hour: 12,
  carrots_per_dollar: 15,
  morning_reminder_time: null,
  evening_reminder_time: null,
  morning_escalation_minutes: 15,
  evening_escalation_minutes: 15,
};

async function renderSettings() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ReminderSettings /></QueryClientProvider>);
  await screen.findByLabelText("Morning routine reminder");
  return client;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.fetchSettings).mockResolvedValue(baseSettings);
  vi.mocked(api.updateSettings).mockImplementation(async (data) => ({ ...baseSettings, ...data }));
});

describe("ReminderSettings", () => {
  it("shows the per-device reminders control alongside the routine reminders", async () => {
    await renderSettings();
    expect(screen.getByRole("region", { name: "📱 Reminders on this device" })).toBeInTheDocument();
    expect(await screen.findByText(/available in the installed\/production app/)).toBeInTheDocument();
  });

  it("renders empty reminder fields by default", async () => {
    await renderSettings();
    expect(screen.getByLabelText("Morning routine reminder")).toHaveValue("");
    expect(screen.getByLabelText("Evening routine reminder")).toHaveValue("");
    expect(screen.queryByText("Clear", { selector: "button" })).not.toBeInTheDocument();
  });

  it("renders persisted reminder times", async () => {
    vi.mocked(api.fetchSettings).mockResolvedValue({
      ...baseSettings,
      morning_reminder_time: "07:00",
      evening_reminder_time: "19:30",
    });
    await renderSettings();
    expect(screen.getByLabelText("Morning routine reminder")).toHaveValue("07:00");
    expect(screen.getByLabelText("Evening routine reminder")).toHaveValue("19:30");
  });

  it("saves the morning reminder time when changed", async () => {
    await renderSettings();
    const input = screen.getByLabelText("Morning routine reminder");
    await userEvent.type(input, "0700");
    await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ morning_reminder_time: "07:00" }));
  });

  it("saves the evening reminder time independently", async () => {
    await renderSettings();
    const input = screen.getByLabelText("Evening routine reminder");
    await userEvent.type(input, "1930");
    await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ evening_reminder_time: "19:30" }));
  });

  it("clears a reminder time with the Clear button", async () => {
    vi.mocked(api.fetchSettings).mockResolvedValue({ ...baseSettings, morning_reminder_time: "07:00" });
    await renderSettings();
    await userEvent.click(screen.getAllByRole("button", { name: "Clear" })[0]);
    await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ morning_reminder_time: null }));
    expect(screen.getByLabelText("Morning routine reminder")).toHaveValue("");
  });

  it("shows an error alert when saving fails", async () => {
    vi.mocked(api.updateSettings).mockRejectedValue(new Error("Save failed"));
    await renderSettings();
    await userEvent.type(screen.getByLabelText("Morning routine reminder"), "0700");
    await screen.findByRole("alert");
  });
});

describe("ReminderSettings escalation window", () => {
  it("renders the default escalation minutes for both routines", async () => {
    await renderSettings();
    expect(screen.getByLabelText("Morning escalation window (minutes)")).toHaveValue(15);
    expect(screen.getByLabelText("Evening escalation window (minutes)")).toHaveValue(15);
  });

  it("renders persisted escalation minutes", async () => {
    vi.mocked(api.fetchSettings).mockResolvedValue({
      ...baseSettings,
      morning_escalation_minutes: 20,
      evening_escalation_minutes: 5,
    });
    await renderSettings();
    expect(screen.getByLabelText("Morning escalation window (minutes)")).toHaveValue(20);
    expect(screen.getByLabelText("Evening escalation window (minutes)")).toHaveValue(5);
  });

  it("saves the morning escalation minutes when changed", async () => {
    await renderSettings();
    const input = screen.getByLabelText("Morning escalation window (minutes)");
    await userEvent.clear(input);
    await userEvent.type(input, "20");
    await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ morning_escalation_minutes: 20 }));
  });

  it("saves the evening escalation minutes independently", async () => {
    await renderSettings();
    const input = screen.getByLabelText("Evening escalation window (minutes)");
    await userEvent.clear(input);
    await userEvent.type(input, "5");
    await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ evening_escalation_minutes: 5 }));
  });

  it("allows setting the escalation window to zero to disable it", async () => {
    await renderSettings();
    const input = screen.getByLabelText("Morning escalation window (minutes)");
    await userEvent.clear(input);
    await userEvent.type(input, "0");
    await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ morning_escalation_minutes: 0 }));
  });

  it("does not save while the escalation field is cleared", async () => {
    await renderSettings();
    const input = screen.getByLabelText("Morning escalation window (minutes)");
    await userEvent.clear(input);
    expect(api.updateSettings).not.toHaveBeenCalled();
    expect(input).toHaveValue(null);
  });

  it("shows an error alert when saving the escalation window fails", async () => {
    vi.mocked(api.updateSettings).mockRejectedValue(new Error("Save failed"));
    await renderSettings();
    const input = screen.getByLabelText("Morning escalation window (minutes)");
    await userEvent.clear(input);
    await userEvent.type(input, "20");
    await screen.findByRole("alert");
  });
});


it("withholds controls on a failed initial load and retries", async () => {
  vi.mocked(api.fetchSettings).mockRejectedValueOnce(new Error("offline"));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ReminderSettings /></QueryClientProvider>);
  expect(screen.queryByLabelText("Morning routine reminder")).not.toBeInTheDocument();
  await screen.findByRole("alert");
  expect(screen.queryByLabelText("Morning routine reminder")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  await screen.findByLabelText("Morning routine reminder");
});

it.each(["Morning", "Evening"])("retries a failed %s clear and keeps the successful clear empty", async (routine) => {
  let stored: Settings = { ...baseSettings, morning_reminder_time: "07:00", evening_reminder_time: "19:00" };
  const field = routine === "Morning" ? "morning_reminder_time" : "evening_reminder_time";
  const expected = { ...stored, [field]: null };
  vi.mocked(api.fetchSettings).mockImplementation(async () => stored);
  vi.mocked(api.updateSettings)
    .mockRejectedValueOnce(new Error("offline"))
    .mockImplementation(async data => (stored = { ...stored, ...data }));
  const client = await renderSettings();
  const input = screen.getByLabelText(`${routine} routine reminder`);
  const buttons = screen.getAllByRole("button", { name: "Clear" });
  await userEvent.click(buttons[routine === "Morning" ? 0 : 1]);
  await screen.findByRole("button", { name: "Retry save" });
  expect(input).toHaveValue("");
  await userEvent.click(screen.getByRole("button", { name: "Retry save" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  expect(input).toHaveValue("");
  expect(api.updateSettings).toHaveBeenCalledTimes(2);
  expect(api.updateSettings).toHaveBeenNthCalledWith(2, { [field]: null });
  await waitFor(() => expect(client.getQueryData(["settings"])).toEqual(expected));
});

it("serializes edits, preserves the latest draft and cancels stale reads", async () => {
  let finishFirst!: (value: Settings) => void;
  let finishSecond!: (value: Settings) => void;
  vi.mocked(api.updateSettings)
    .mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }))
    .mockImplementationOnce(() => new Promise(resolve => { finishSecond = resolve; }));
  const client = await renderSettings();
  let finishRead!: (value: Settings) => void;
  vi.mocked(api.fetchSettings).mockImplementationOnce(() => new Promise(resolve => { finishRead = resolve; }));
  void client.refetchQueries({ queryKey: ["settings"] });
  const input = screen.getByLabelText("Morning routine reminder");
  fireEvent.change(input, { target: { value: "07:00" } });
  await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
  fireEvent.change(input, { target: { value: "08:00" } });
  await act(async () => finishFirst({ ...baseSettings, morning_reminder_time: "07:00" }));
  await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(2));
  expect(input).toHaveValue("08:00");
  expect(client.getQueryData(["settings"])).toEqual(baseSettings);
  await act(async () => finishSecond({ ...baseSettings, morning_reminder_time: "08:00" }));
  await act(async () => finishRead(baseSettings));
  await waitFor(() => expect(client.getQueryData<Settings>(["settings"])?.morning_reminder_time).toBe("08:00"));
  expect(input).toHaveValue("08:00");
});

it("publishes the last successful write when the final queued write fails", async () => {
  let finishFirst!: (value: Settings) => void;
  vi.mocked(api.updateSettings)
    .mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }))
    .mockRejectedValueOnce(new Error("offline"));
  const client = await renderSettings();
  const morning = screen.getByLabelText("Morning routine reminder");
  const evening = screen.getByLabelText("Evening routine reminder");
  fireEvent.change(morning, { target: { value: "07:00" } });
  await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(1));
  fireEvent.change(evening, { target: { value: "19:00" } });

  const saved = { ...baseSettings, morning_reminder_time: "07:00" };
  await act(async () => finishFirst(saved));
  await screen.findByRole("button", { name: "Retry save" });
  expect(client.getQueryData(["settings"])).toEqual(saved);
  expect(evening).toHaveValue("19:00");

  vi.mocked(api.fetchSettings).mockRejectedValueOnce(new Error("refresh failed"));
  await act(() => client.refetchQueries({ queryKey: ["settings"] }));
  expect(screen.getByRole("button", { name: "Retry save" })).toBeVisible();

  vi.mocked(api.fetchSettings).mockResolvedValueOnce({ ...saved, morning_reminder_time: "08:00" });
  await act(() => client.refetchQueries({ queryKey: ["settings"] }));
  await waitFor(() => expect(morning).toHaveValue("08:00"));
  expect(evening).toHaveValue("19:00");
});

it("times out the settings PUT and advances the queue", async () => {
  const { updateSettings } = await vi.importActual<typeof api>("@/lib/api");
  vi.mocked(api.updateSettings).mockImplementation(updateSettings);
  const controller = new AbortController();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(controller.signal);
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockImplementationOnce(async (_url, init) => new Promise((_resolve, reject) => {
      const signal = init?.signal;
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
    }))
    .mockResolvedValueOnce(Response.json({ ...baseSettings, evening_reminder_time: "19:00" }));
  vi.stubGlobal("fetch", fetch);
  try {
    const client = await renderSettings();
    const morning = screen.getByLabelText("Morning routine reminder");
    fireEvent.change(morning, { target: { value: "07:00" } });
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("Evening routine reminder"), { target: { value: "19:00" } });
    expect(timeout).toHaveBeenCalledWith(10_000);
    await act(async () => controller.abort(new DOMException("Timed out", "TimeoutError")));

    expect(await screen.findByRole("alert")).toHaveTextContent("The server may already have applied the change.");
    await waitFor(() => expect(client.getQueryData<Settings>(["settings"])?.evening_reminder_time).toBe("19:00"));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(morning).toHaveValue("07:00");
  } finally {
    timeout.mockRestore();
    vi.unstubAllGlobals();
  }
});
