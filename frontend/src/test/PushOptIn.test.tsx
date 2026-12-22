import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PushOptIn, urlBase64ToUint8Array } from "@/components/PushOptIn";

vi.mock("@/lib/api", () => ({
  fetchVapidPublicKey: vi.fn(),
  savePushSubscription: vi.fn(),
  deletePushSubscription: vi.fn(),
}));

import * as api from "@/lib/api";

const VAPID_KEY = "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U";
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/device-1";

type FakeSubscription = { endpoint: string; toJSON: () => PushSubscriptionJSON; unsubscribe: ReturnType<typeof vi.fn> };

function fakeSubscription(): FakeSubscription {
  return {
    endpoint: ENDPOINT,
    toJSON: () => ({ endpoint: ENDPOINT, expirationTime: null, keys: { p256dh: "p256dh-key", auth: "auth-key" } }),
    unsubscribe: vi.fn().mockResolvedValue(true),
  };
}

let permission: NotificationPermission;
let currentSubscription: FakeSubscription | null;
const requestPermission = vi.fn<() => Promise<NotificationPermission>>();
const subscribe = vi.fn();
const getSubscription = vi.fn();
const getRegistration = vi.fn();

function installBrowserPush({ registered = true }: { registered?: boolean } = {}) {
  const registration = { pushManager: { subscribe, getSubscription } };
  getRegistration.mockResolvedValue(registered ? registration : undefined);
  getSubscription.mockImplementation(async () => currentSubscription);
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { getRegistration, ready: Promise.resolve(registration) },
  });
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", {
    get permission() {
      return permission;
    },
    requestPermission,
  });
}

async function expectState(state: string) {
  await waitFor(() => expect(document.querySelector("[data-state]")).toHaveAttribute("data-state", state));
}

beforeEach(() => {
  vi.resetAllMocks();
  permission = "default";
  currentSubscription = null;
  vi.mocked(api.fetchVapidPublicKey).mockResolvedValue({ public_key: VAPID_KEY });
  vi.mocked(api.savePushSubscription).mockResolvedValue(undefined);
  vi.mocked(api.deletePushSubscription).mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

describe("PushOptIn state on load", () => {
  it("is unsupported when the browser has no service worker or PushManager", async () => {
    render(<PushOptIn />);
    await expectState("unsupported");
    expect(screen.getByText(/available in the installed\/production app/)).toBeInTheDocument();
    expect(api.fetchVapidPublicKey).not.toHaveBeenCalled();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("is unsupported in a dev build where no service worker is registered", async () => {
    installBrowserPush({ registered: false });
    render(<PushOptIn />);
    await expectState("unsupported");
    expect(screen.getByText(/available in the installed\/production app/)).toBeInTheDocument();
  });

  it("is not configured when the server has no VAPID key", async () => {
    installBrowserPush();
    vi.mocked(api.fetchVapidPublicKey).mockResolvedValue({ public_key: null });
    render(<PushOptIn />);
    await expectState("unconfigured");
    expect(screen.getByText(/no VAPID key/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("is blocked when notification permission was denied", async () => {
    installBrowserPush();
    permission = "denied";
    render(<PushOptIn />);
    await expectState("blocked");
    expect(screen.getByText(/blocked for this site/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("is off when there is no subscription", async () => {
    installBrowserPush();
    render(<PushOptIn />);
    await expectState("off");
    expect(screen.getByRole("button", { name: "Turn on" })).toBeInTheDocument();
  });

  it("is on when permission is granted and the device is subscribed", async () => {
    installBrowserPush();
    permission = "granted";
    currentSubscription = fakeSubscription();
    render(<PushOptIn />);
    await expectState("on");
    expect(screen.getByRole("button", { name: "Turn off" })).toBeInTheDocument();
  });

  it("offers a retry when the key can't be fetched", async () => {
    installBrowserPush();
    vi.mocked(api.fetchVapidPublicKey).mockRejectedValueOnce(new Error("API 502: down"));
    render(<PushOptIn />);
    await expectState("error");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await expectState("off");
  });
});

describe("PushOptIn turning on", () => {
  it("requests permission, subscribes with the decoded VAPID key, and posts the subscription", async () => {
    installBrowserPush();
    requestPermission.mockImplementation(async () => (permission = "granted"));
    subscribe.mockImplementation(async () => (currentSubscription = fakeSubscription()));
    render(<PushOptIn />);
    await userEvent.click(await screen.findByRole("button", { name: "Turn on" }));

    await expectState("on");
    expect(requestPermission).toHaveBeenCalledOnce();
    expect(subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_KEY) });
    expect(api.savePushSubscription).toHaveBeenCalledWith({ endpoint: ENDPOINT, keys: { p256dh: "p256dh-key", auth: "auth-key" } });
  });

  it("shows blocked and does not subscribe when permission is denied", async () => {
    installBrowserPush();
    requestPermission.mockImplementation(async () => (permission = "denied"));
    render(<PushOptIn />);
    await userEvent.click(await screen.findByRole("button", { name: "Turn on" }));

    await expectState("blocked");
    expect(subscribe).not.toHaveBeenCalled();
    expect(api.savePushSubscription).not.toHaveBeenCalled();
  });

  it("stays off when the permission prompt is dismissed", async () => {
    installBrowserPush();
    requestPermission.mockResolvedValue("default");
    render(<PushOptIn />);
    await userEvent.click(await screen.findByRole("button", { name: "Turn on" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Turn on" })).toBeEnabled());
    await expectState("off");
    expect(subscribe).not.toHaveBeenCalled();
  });

  it("unsubscribes the browser and shows an error when the server rejects the subscription", async () => {
    installBrowserPush();
    requestPermission.mockImplementation(async () => (permission = "granted"));
    const subscription = fakeSubscription();
    subscribe.mockResolvedValue(subscription);
    vi.mocked(api.savePushSubscription).mockRejectedValue(new Error("API 422: bad"));
    render(<PushOptIn />);
    await userEvent.click(await screen.findByRole("button", { name: "Turn on" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t turn on reminders");
    expect(subscription.unsubscribe).toHaveBeenCalledOnce();
    await expectState("off");
  });
});

describe("PushOptIn turning off", () => {
  it("deletes the subscription on the server and unsubscribes the browser", async () => {
    installBrowserPush();
    permission = "granted";
    const subscription = fakeSubscription();
    currentSubscription = subscription;
    render(<PushOptIn />);
    await userEvent.click(await screen.findByRole("button", { name: "Turn off" }));

    await expectState("off");
    expect(api.deletePushSubscription).toHaveBeenCalledWith(ENDPOINT);
    expect(subscription.unsubscribe).toHaveBeenCalledOnce();
  });

  it("still unsubscribes when the server no longer knows the endpoint", async () => {
    installBrowserPush();
    permission = "granted";
    const subscription = fakeSubscription();
    currentSubscription = subscription;
    vi.mocked(api.deletePushSubscription).mockRejectedValue(new Error("API 404: Subscription not found"));
    render(<PushOptIn />);
    await userEvent.click(await screen.findByRole("button", { name: "Turn off" }));

    await expectState("off");
    expect(subscription.unsubscribe).toHaveBeenCalledOnce();
  });

  it("stays on and shows an error when the server delete fails", async () => {
    installBrowserPush();
    permission = "granted";
    const subscription = fakeSubscription();
    currentSubscription = subscription;
    vi.mocked(api.deletePushSubscription).mockRejectedValue(new Error("API 502: down"));
    render(<PushOptIn />);
    await userEvent.click(await screen.findByRole("button", { name: "Turn off" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t turn off reminders");
    expect(subscription.unsubscribe).not.toHaveBeenCalled();
    await expectState("on");
  });
});

describe("urlBase64ToUint8Array", () => {
  it("decodes unpadded base64url", () => {
    expect(Array.from(urlBase64ToUint8Array("-_8"))).toEqual([0xfb, 0xff]);
    expect(urlBase64ToUint8Array(VAPID_KEY)).toHaveLength(65);
  });
});
