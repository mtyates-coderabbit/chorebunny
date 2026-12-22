"use client";

import { useState } from "react";
import { PushOptIn } from "@/components/PushOptIn";
import { useSettings, useSettingsMutation } from "@/hooks/useSettings";

type TimeField = "morning_reminder_time" | "evening_reminder_time";
type MinutesField = "morning_escalation_minutes" | "evening_escalation_minutes";
type Field = TimeField | MinutesField;

type Draft = { value: string; status: "pending" | "failed" | "timedOut" };

const MINUTES_FIELDS: MinutesField[] = ["morning_escalation_minutes", "evening_escalation_minutes"];

function isMinutesField(field: Field): field is MinutesField {
  return (MINUTES_FIELDS as Field[]).includes(field);
}

/** Parent admin section for setting (or clearing) each routine's daily push-reminder time and its escalation window. */
export function ReminderSettings() {
  const { data: settings, isPending, refetch } = useSettings();
  const [drafts, setDrafts] = useState<Partial<Record<Field, Draft>>>({});
  const update = useSettingsMutation();

  if (!settings && isPending) return <p role="status">Loading reminder settings…</p>;
  if (!settings) return (
    <div role="alert">
      Couldn&apos;t load reminder settings.
      <button type="button" onClick={() => void refetch()}>Retry</button>
    </div>
  );

  const morning = drafts.morning_reminder_time?.value ?? settings.morning_reminder_time ?? "";
  const evening = drafts.evening_reminder_time?.value ?? settings.evening_reminder_time ?? "";
  const morningEscalation = drafts.morning_escalation_minutes?.value ?? String(settings.morning_escalation_minutes);
  const eveningEscalation = drafts.evening_escalation_minutes?.value ?? String(settings.evening_escalation_minutes);
  const failures = Object.entries(drafts).filter(([, draft]) => draft.status !== "pending");

  const save = async (field: Field, value: string) => {
    if (isMinutesField(field) && !/^\d+$/.test(value)) {
      // Hold the raw (empty or incomplete) digits locally; wait for a complete number before saving.
      setDrafts(current => ({ ...current, [field]: { value, status: "pending" } }));
      return;
    }
    const draft: Draft = { value, status: "pending" };
    setDrafts(current => ({ ...current, [field]: draft }));
    let failure: Draft["status"] | undefined;
    try {
      const payload = isMinutesField(field) ? { [field]: Number(value) } : { [field]: value || null };
      await update.mutateAsync(payload);
    } catch (error) {
      failure = error && typeof error === "object" && "name" in error && error.name === "TimeoutError"
        ? "timedOut" : "failed";
    }
    setDrafts(current => {
      if (current[field] !== draft) return current;
      const next = { ...current };
      if (failure) next[field] = { value, status: failure };
      else delete next[field];
      return next;
    });
  };

  return (
    <div className="max-w-2xl mx-auto px-6 pt-6 space-y-4">
      <h2 className="text-xl font-extrabold text-gray-800">🔔 Routine reminders</h2>
      <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 space-y-4">
        <div>
          <label htmlFor="morning-reminder-time" className="block text-sm font-bold text-gray-700 mb-1">
            Morning routine reminder
          </label>
          <div className="flex items-center gap-2">
            <input
              id="morning-reminder-time"
              type="time"
              className="border border-gray-200 rounded-xl px-3 py-2 text-sm"
              value={morning}
              onChange={(e) => void save("morning_reminder_time", e.target.value)}
            />
            {morning && (
              <button
                type="button"
                onClick={() => void save("morning_reminder_time", "")}
                className="text-sm text-gray-500 hover:text-gray-700"
              >
                Clear
              </button>
            )}
          </div>
          <label htmlFor="morning-escalation-minutes" className="block text-sm font-bold text-gray-700 mt-3 mb-1">
            Morning escalation window (minutes)
          </label>
          <input
            id="morning-escalation-minutes"
            type="number"
            min={0}
            inputMode="numeric"
            className="border border-gray-200 rounded-xl px-3 py-2 text-sm w-24"
            value={morningEscalation}
            onChange={(e) => void save("morning_escalation_minutes", e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="evening-reminder-time" className="block text-sm font-bold text-gray-700 mb-1">
            Evening routine reminder
          </label>
          <div className="flex items-center gap-2">
            <input
              id="evening-reminder-time"
              type="time"
              className="border border-gray-200 rounded-xl px-3 py-2 text-sm"
              value={evening}
              onChange={(e) => void save("evening_reminder_time", e.target.value)}
            />
            {evening && (
              <button
                type="button"
                onClick={() => void save("evening_reminder_time", "")}
                className="text-sm text-gray-500 hover:text-gray-700"
              >
                Clear
              </button>
            )}
          </div>
          <label htmlFor="evening-escalation-minutes" className="block text-sm font-bold text-gray-700 mt-3 mb-1">
            Evening escalation window (minutes)
          </label>
          <input
            id="evening-escalation-minutes"
            type="number"
            min={0}
            inputMode="numeric"
            className="border border-gray-200 rounded-xl px-3 py-2 text-sm w-24"
            value={eveningEscalation}
            onChange={(e) => void save("evening_escalation_minutes", e.target.value)}
          />
        </div>
        {failures.length > 0 && (
          <p role="alert" className="text-sm text-red-500">
            {failures.some(([, draft]) => draft.status === "timedOut")
              ? "Saving timed out. The server may already have applied the change."
              : "Couldn’t save that change."}
            <button type="button" onClick={() => {
              for (const [field, draft] of failures) void save(field as Field, draft.value);
            }}>Retry save</button>
          </p>
        )}
      </div>
      <PushOptIn />
    </div>
  );
}
