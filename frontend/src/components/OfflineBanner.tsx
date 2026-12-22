"use client";

import { useSyncExternalStore } from "react";

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** Shows a friendly notice while the browser reports no network; renders nothing when online. */
export function OfflineBanner() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  if (online) return null;

  return (
    <div
      role="status"
      className="sticky top-0 z-50 px-4 py-2 text-center text-sm font-bold text-white"
      style={{ background: "#F97316" }}
    >
      You&apos;re offline — your chores will be here when you&apos;re back online.
    </div>
  );
}
