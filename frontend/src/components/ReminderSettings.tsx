"use client";

import { useState } from "react";
import { useSettings, useSettingsMutation } from "@/hooks/useSettings";

type ReminderField = "morning_reminder_time" | "evening_reminder_time";

type Draft = { value: string; status: "pending" | "failed" | "timedOut" };

/** Parent admin section for setting (or clearing) the daily push-reminder time for each routine. */
export function ReminderSettings() {
  const { data: settings, isPending, refetch } = useSettings();
  const [drafts, setDrafts] = useState<Partial<Record<ReminderField, Draft>>>({});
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
  const failures = Object.entries(drafts).filter(([, draft]) => draft.status !== "pending");

  const save = async (field: ReminderField, value: string) => {
    const draft: Draft = { value, status: "pending" };
    setDrafts(current => ({ ...current, [field]: draft }));
    let failure: Draft["status"] | undefined;
    try {
      await update.mutateAsync({ [field]: value || null });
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
        </div>
        {failures.length > 0 && (
          <p role="alert" className="text-sm text-red-500">
            {failures.some(([, draft]) => draft.status === "timedOut")
              ? "Saving timed out. The server may already have applied the change."
              : "Couldn’t save that change."}
            <button type="button" onClick={() => {
              for (const [field, draft] of failures) void save(field as ReminderField, draft.value);
            }}>Retry save</button>
          </p>
        )}
      </div>
    </div>
  );
}
