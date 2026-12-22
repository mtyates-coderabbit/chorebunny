"use client";

import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useParentLock } from "@/hooks/useParentLock";
import { apiErrorStatus, lockParent, unlockParent } from "@/lib/api";
import { PinPad } from "./PinPad";

/** Return a friendly "try again" message for a lockout ending at the given ISO time. */
export function lockoutMessage(lockedUntil: string): string {
  const minutes = Math.max(1, Math.ceil((Date.parse(lockedUntil) - Date.now()) / 60_000));
  return `Too many tries. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

/** Shows a PIN pad instead of its children while a parent PIN is set and this browser is locked; adds a Lock button when unlocked. */
export function ParentGate({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const { data: status, isPending, refetch } = useParentLock();
  const [error, setError] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["parent-lock"] });

  const unlock = useMutation({
    mutationFn: unlockParent,
    onSuccess: () => {
      setError(null);
      return refresh();
    },
    onError: (err) => {
      const code = apiErrorStatus(err);
      setError(code === 403 ? "That's not the right PIN. Try again!" : code === 429 ? null : "Something went wrong. Try again.");
      if (code === 429) void refresh();
    },
  });
  const lock = useMutation({ mutationFn: lockParent, onSettled: refresh });

  if (!status && isPending) return <p role="status" className="text-center py-10 text-gray-500">Loading…</p>;
  if (!status) return (
    <div role="alert" className="text-center py-10">
      Couldn&apos;t check the parent lock.{" "}
      <button type="button" className="font-semibold text-orange-500" onClick={() => void refetch()}>Retry</button>
    </div>
  );

  if (status.pin_set && !status.unlocked) {
    const lockedUntil = status.locked_until;
    return (
      <div className="max-w-md mx-auto px-6 pt-10 pb-16 text-center space-y-6">
        <div className="space-y-2">
          <div className="text-5xl" aria-hidden>🔒</div>
          <h1 className="text-2xl font-extrabold text-gray-800">Grown-ups only</h1>
          <p className="text-gray-500">Enter the parent PIN to manage chores and rewards.</p>
        </div>
        {lockedUntil && <p role="alert" className="text-sm font-semibold text-red-500">{lockoutMessage(lockedUntil)}</p>}
        <PinPad onSubmit={(pin) => unlock.mutate(pin)} disabled={lockedUntil !== null || unlock.isPending} error={error} />
      </div>
    );
  }

  return (
    <>
      {status.pin_set && (
        <div className="max-w-2xl mx-auto px-6 pt-2 flex justify-end">
          <button
            type="button"
            onClick={() => lock.mutate()}
            disabled={lock.isPending}
            className="text-sm font-semibold text-gray-600 hover:text-gray-800 bg-white rounded-xl px-3 py-2 shadow-sm border border-gray-100"
          >
            🔒 Lock
          </button>
        </div>
      )}
      {children}
    </>
  );
}
