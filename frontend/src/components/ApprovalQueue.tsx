"use client";

import { usePendingCompletions, useResolveCompletion } from "@/hooks/useApprovals";
import { useChildren } from "@/hooks/useChildren";

/** Parent admin queue of completions awaiting a parent check, grouped by child, with approve and reject actions. */
export function ApprovalQueue() {
  const { data: children = [] } = useChildren();
  const { data: pending = [], isLoading } = usePendingCompletions();
  const { approve, reject } = useResolveCompletion();

  const hasError = approve.isError || reject.isError;

  if (!hasError && (isLoading || pending.length === 0)) return null;

  const busy = approve.isPending || reject.isPending;

  return (
    <div className="max-w-2xl mx-auto px-6 pt-6 space-y-4">
      <h2 className="text-xl font-extrabold text-gray-800">👀 Chores to check</h2>
      {children
        .filter((child) => pending.some((c) => c.child_id === child.id))
        .map((child) => (
          <div key={child.id} className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 space-y-2">
            <h3 className="font-bold text-gray-700">
              {child.avatar} {child.name}
            </h3>
            <ul className="space-y-2">
              {pending
                .filter((c) => c.child_id === child.id)
                .map((completion) => (
                  <li key={completion.id} className="flex items-center gap-3">
                    <div className="flex-1">
                      <p className="font-semibold text-gray-800">{completion.task_name}</p>
                      <p className="text-sm text-gray-500">
                        {completion.routine === "morning" ? "☀️" : "🌙"} {completion.completion_date} ·{" "}
                        <span className="text-orange-600">{completion.carrot_value} 🥕</span>
                      </p>
                    </div>
                    <button
                      disabled={busy}
                      onClick={() => {
                        reject.reset();
                        approve.mutate(completion.id);
                      }}
                      className="bg-green-400 text-white font-bold text-sm rounded-xl px-3 py-1.5 disabled:opacity-50"
                    >
                      Approve
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => {
                        approve.reset();
                        reject.mutate(completion.id);
                      }}
                      className="text-sm text-gray-500 rounded-xl px-3 py-1.5 border border-gray-200 disabled:opacity-50"
                    >
                      Not yet
                    </button>
                  </li>
                ))}
            </ul>
          </div>
        ))}
      {hasError && (
        <p role="alert" className="text-sm text-red-500">
          Couldn&apos;t update that chore — it may already have been checked.
        </p>
      )}
    </div>
  );
}
