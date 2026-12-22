"use client";

import { useCallback, useEffect, useState } from "react";

const MAX_DIGITS = 6;
const MIN_DIGITS = 4;
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

type Props = {
  onSubmit: (pin: string) => void;
  disabled?: boolean;
  error?: string | null;
};

/** Kid-friendly numeric keypad that collects a 4–6 digit PIN, also accepting digits, Backspace and Enter from a keyboard. */
export function PinPad({ onSubmit, disabled = false, error }: Props) {
  const [pin, setPin] = useState("");

  const press = useCallback((digit: string) => setPin(current => (current.length < MAX_DIGITS ? current + digit : current)), []);
  const backspace = useCallback(() => setPin(current => current.slice(0, -1)), []);
  const submit = useCallback(() => {
    if (pin.length < MIN_DIGITS || disabled) return;
    onSubmit(pin);
    setPin("");
  }, [pin, disabled, onSubmit]);

  useEffect(() => {
    if (disabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (/^\d$/.test(event.key)) press(event.key);
      else if (event.key === "Backspace") backspace();
      else if (event.key === "Enter") submit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [disabled, press, backspace, submit]);

  const keyClass = "h-16 rounded-xl bg-white border border-orange-100 shadow-sm text-2xl font-extrabold text-gray-700 hover:bg-orange-50 disabled:opacity-40";

  return (
    <div className="w-full max-w-xs mx-auto space-y-4">
      <div className="flex justify-center gap-3" aria-label={`${pin.length} digits entered`} role="status">
        {Array.from({ length: MAX_DIGITS }, (_, i) => (
          <span
            key={i}
            className={`h-4 w-4 rounded-full border-2 ${i < pin.length ? "bg-orange-500 border-orange-500" : "border-orange-200"}`}
          />
        ))}
      </div>
      {error && <p role="alert" className="text-center text-sm font-semibold text-red-500">{error}</p>}
      <div className="grid grid-cols-3 gap-3">
        {KEYS.map(digit => (
          <button key={digit} type="button" className={keyClass} disabled={disabled} onClick={() => press(digit)}>
            {digit}
          </button>
        ))}
        <button type="button" className={keyClass} disabled={disabled || pin.length === 0} onClick={backspace} aria-label="Delete digit">
          ⌫
        </button>
        <button type="button" className={keyClass} disabled={disabled} onClick={() => press("0")}>
          0
        </button>
        <button
          type="button"
          className="h-16 rounded-xl bg-orange-500 text-white text-lg font-extrabold shadow-sm hover:bg-orange-600 disabled:opacity-40"
          disabled={disabled || pin.length < MIN_DIGITS}
          onClick={submit}
        >
          Unlock
        </button>
      </div>
    </div>
  );
}
