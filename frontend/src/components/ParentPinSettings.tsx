"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useParentLock } from "@/hooks/useParentLock";
import { apiErrorStatus, clearParentPin, setParentPin } from "@/lib/api";
import { lockoutMessage } from "./ParentGate";

const PIN_PATTERN = /^\d{4,6}$/;

type Message = { tone: "ok" | "error"; text: string };

/** Parent admin section for setting, changing, or removing the kid-mode PIN; changes and removal require the current PIN. */
export function ParentPinSettings() {
  const qc = useQueryClient();
  const { data: status } = useParentLock();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState<Message | null>(null);

  const finish = (text: string) => {
    setCurrent("");
    setNext("");
    setConfirm("");
    setMessage({ tone: "ok", text });
    return qc.invalidateQueries({ queryKey: ["parent-lock"] });
  };
  const fail = async (err: Error) => {
    const code = apiErrorStatus(err);
    if (code === 429) {
      await qc.invalidateQueries({ queryKey: ["parent-lock"] });
      const lockedUntil = qc.getQueryData<{ locked_until: string | null }>(["parent-lock"])?.locked_until;
      setMessage({ tone: "error", text: lockedUntil ? lockoutMessage(lockedUntil) : "Too many tries. Try again later." });
      return;
    }
    setMessage({ tone: "error", text: code === 403 ? "The current PIN is wrong." : "Couldn't save the PIN. Try again." });
  };

  const save = useMutation({
    mutationFn: () => setParentPin(next, status?.pin_set ? current : undefined),
    onSuccess: () => finish(status?.pin_set ? "PIN changed." : "PIN set. Kid mode is on!"),
    onError: fail,
  });
  const clear = useMutation({
    mutationFn: () => clearParentPin(current),
    onSuccess: () => finish("PIN removed. Admin pages are open again."),
    onError: fail,
  });

  if (!status) return null;

  const onSave = (event: FormEvent) => {
    event.preventDefault();
    if (status.pin_set && !PIN_PATTERN.test(current)) return setMessage({ tone: "error", text: "Enter your current PIN." });
    if (!PIN_PATTERN.test(next)) return setMessage({ tone: "error", text: "PINs are 4 to 6 digits." });
    if (next !== confirm) return setMessage({ tone: "error", text: "The new PINs don't match." });
    save.mutate();
  };
  const onClear = () => {
    if (!PIN_PATTERN.test(current)) return setMessage({ tone: "error", text: "Enter your current PIN to remove it." });
    clear.mutate();
  };

  const inputClass = "border border-gray-200 rounded-xl px-3 py-2 text-sm w-32 tracking-widest";
  const pinInput = (id: string, label: string, value: string, onChange: (v: string) => void) => (
    <div>
      <label htmlFor={id} className="block text-sm font-bold text-gray-700 mb-1">{label}</label>
      <input
        id={id}
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={6}
        className={inputClass}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
      />
    </div>
  );

  return (
    <div className="max-w-2xl mx-auto px-6 pt-6 pb-10 space-y-4">
      <h2 className="text-xl font-extrabold text-gray-800">🔒 Parent PIN</h2>
      <form onSubmit={onSave} className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 space-y-4">
        <p className="text-sm text-gray-500">
          {status.pin_set
            ? "Kid mode is on: this page needs the PIN, and it locks itself after a while."
            : "Set a 4–6 digit PIN so kids can't change chores, rewards, or settings."}
        </p>
        <div className="flex flex-wrap gap-4">
          {status.pin_set && pinInput("parent-pin-current", "Current PIN", current, setCurrent)}
          {pinInput("parent-pin-new", status.pin_set ? "New PIN" : "PIN", next, setNext)}
          {pinInput("parent-pin-confirm", status.pin_set ? "Confirm new PIN" : "Confirm PIN", confirm, setConfirm)}
        </div>
        {message && (
          <p role={message.tone === "error" ? "alert" : "status"} className={`text-sm font-semibold ${message.tone === "error" ? "text-red-500" : "text-green-600"}`}>
            {message.text}
          </p>
        )}
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={save.isPending}
            className="bg-orange-500 text-white font-bold text-sm rounded-xl px-4 py-2 hover:bg-orange-600 disabled:opacity-50"
          >
            {status.pin_set ? "Change PIN" : "Set PIN"}
          </button>
          {status.pin_set && (
            <button
              type="button"
              onClick={onClear}
              disabled={clear.isPending}
              className="text-sm font-semibold text-gray-500 hover:text-gray-700 rounded-xl px-4 py-2 border border-gray-200 disabled:opacity-50"
            >
              Remove PIN
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
