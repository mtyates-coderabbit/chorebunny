"use client";

import { useEffect, useState } from "react";
import { deletePushSubscription, fetchVapidPublicKey, savePushSubscription } from "@/lib/api";

type PushState = "loading" | "on" | "off" | "blocked" | "unsupported" | "unconfigured" | "error";

const MESSAGES: Record<PushState, string> = {
  loading: "Checking this device…",
  on: "Reminders are on for this device.",
  off: "Get routine reminders and nudges on this device.",
  blocked: "Notifications are blocked for this site. Allow them in your browser’s site settings, then reload this page.",
  unsupported: "This browser can’t receive reminders here. Device reminders are available in the installed/production app.",
  unconfigured: "Push reminders aren’t set up on the server yet (no VAPID key configured).",
  error: "Couldn’t check reminders on this device.",
};

/** Decodes a base64url VAPID key into the raw bytes pushManager.subscribe expects. */
export function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64Url + "=".repeat((4 - (base64Url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function detectPushState(): Promise<{ state: PushState; key: string | null }> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return { state: "unsupported", key: null };
  }
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) return { state: "unsupported", key: null };
  const { public_key } = await fetchVapidPublicKey();
  if (!public_key) return { state: "unconfigured", key: null };
  if (Notification.permission === "denied") return { state: "blocked", key: public_key };
  const subscription = await registration.pushManager.getSubscription();
  const on = subscription !== null && Notification.permission === "granted";
  return { state: on ? "on" : "off", key: public_key };
}

/** Per-device control that subscribes this browser to routine reminder push notifications, or explains why it can't. */
export function PushOptIn() {
  const [state, setState] = useState<PushState>("loading");
  const [vapidKey, setVapidKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [checkCount, setCheckCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    detectPushState().then(
      ({ state: detected, key }) => {
        if (cancelled) return;
        setState(detected);
        setVapidKey(key);
      },
      () => {
        if (!cancelled) setState("error");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [checkCount]);

  const turnOn = async (key: string) => {
    setBusy(true);
    setActionError(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission === "denied") {
        setState("blocked");
        return;
      }
      if (permission !== "granted") return;
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key),
      });
      const { endpoint, keys } = subscription.toJSON();
      try {
        if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error("Browser returned an incomplete push subscription");
        await savePushSubscription({ endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } });
      } catch (error) {
        await subscription.unsubscribe();
        throw error;
      }
      setState("on");
    } catch {
      setActionError("Couldn’t turn on reminders for this device. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    setBusy(true);
    setActionError(null);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await deletePushSubscription(subscription.endpoint).catch((error: unknown) => {
          if (!(error instanceof Error && error.message.startsWith("API 404"))) throw error;
        });
        await subscription.unsubscribe();
      }
      setState("off");
    } catch {
      setActionError("Couldn’t turn off reminders for this device. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="push-opt-in-heading" className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 space-y-3">
      <h3 id="push-opt-in-heading" className="text-base font-extrabold text-gray-800">📱 Reminders on this device</h3>
      <p aria-live="polite" data-state={state} className="text-sm text-gray-600">{MESSAGES[state]}</p>
      {state === "off" && vapidKey && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void turnOn(vapidKey)}
          className="px-4 py-2 rounded-xl text-sm font-semibold bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50"
        >
          {busy ? "Turning on…" : "Turn on"}
        </button>
      )}
      {state === "on" && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void turnOff()}
          className="px-4 py-2 rounded-xl text-sm font-semibold border border-gray-200 text-gray-700 hover:border-orange-300 disabled:opacity-50"
        >
          {busy ? "Turning off…" : "Turn off"}
        </button>
      )}
      {state === "error" && (
        <button
          type="button"
          onClick={() => {
            setState("loading");
            setCheckCount(count => count + 1);
          }}
          className="px-4 py-2 rounded-xl text-sm font-semibold border border-gray-200 text-gray-700 hover:border-orange-300"
        >
          Retry
        </button>
      )}
      {actionError && <p role="alert" className="text-sm text-red-500">{actionError}</p>}
    </section>
  );
}
