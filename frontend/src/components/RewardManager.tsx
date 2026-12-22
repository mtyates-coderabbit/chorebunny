"use client";

import { useRef, useState } from "react";
import { useImportReward, useRewardMutations, useRewards } from "@/hooks/useRewards";

interface EditState {
  id: number;
  name: string;
  carrot_cost: string;
}

interface ImportAttempt {
  revision: number;
  pending: boolean;
  afterSettled?: () => void;
}

/** Translate a thrown API error into actionable text; `req()` in api.ts throws `API {status}: {body}` for HTTP failures. */
function describeError(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  const match = message.match(/^API (\d+): ([\s\S]*)$/);
  if (!match) return "Couldn't reach the server. Check your connection and try again.";
  const [, status, body] = match;
  if (status === "422") {
    try {
      const parsed = JSON.parse(body) as { detail?: { msg: string }[] };
      const detail = parsed.detail?.[0]?.msg;
      if (detail) return `Couldn't save: ${detail}.`;
    } catch {
      // body wasn't JSON; fall through to the generic 422 message below
    }
    return "Couldn't save: the name can't be blank and the cost must be a whole number of at least 1.";
  }
  if (status === "401" || status === "403") return "You're signed out. Refresh the page and try again.";
  if (status === "404") return "That reward no longer exists. Refresh the page to see the current list.";
  return `Couldn't save that change (server error ${status}). Try again in a moment.`;
}

/** Translate a failed import into actionable text; the import endpoint returns a plain-string detail message, not a validation-error list. */
function describeImportError(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  const match = message.match(/^API (\d+): ([\s\S]*)$/);
  if (!match) return "Couldn't reach the server. Check your connection and try again.";
  const [, status, body] = match;
  try {
    const parsed = JSON.parse(body) as { detail?: string };
    if (typeof parsed.detail === "string" && parsed.detail) return parsed.detail;
  } catch {
    // body wasn't JSON; fall through to the generic message below
  }
  return `Couldn't import that product (server error ${status}). Try again in a moment.`;
}

/** Parent admin section for creating, editing, deactivating, and deleting rewards. */
export function RewardManager() {
  const { data: rewards = [], isLoading } = useRewards();
  const { create, update, remove } = useRewardMutations();
  const importReward = useImportReward();

  const [form, setForm] = useState({ name: "", carrot_cost: "" });
  const [importUrl, setImportUrl] = useState("");
  const [importedImageUrl, setImportedImageUrl] = useState<string | null>(null);
  const [editing, setEditing] = useState<EditState | null>(null);
  const [waitingForImport, setWaitingForImport] = useState(false);
  const draftRevision = useRef(0);
  const lastRewardEdit = useRef(0);
  const appliedImports = useRef(0);
  const latestImport = useRef<ImportAttempt | null>(null);

  const resetErrors = () => {
    if (create.isError) create.reset();
    if (update.isError) update.reset();
    if (remove.isError) remove.reset();
    if (importReward.isError) importReward.reset();
  };

  const handleImport = (e: React.FormEvent) => {
    e.preventDefault();
    resetErrors();
    if (!importUrl.trim()) return;
    const attempt: ImportAttempt = { revision: draftRevision.current, pending: true };
    latestImport.current = attempt;
    importReward.mutate(importUrl, {
      onSuccess: (result) => {
        if (attempt.revision !== draftRevision.current) return;
        appliedImports.current++;
        setForm({ name: result.name, carrot_cost: String(result.suggested_carrot_cost) });
        setImportedImageUrl(result.image_url);
      },
      onSettled: () => {
        attempt.pending = false;
        attempt.afterSettled?.();
        attempt.afterSettled = undefined;
      },
    });
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (create.isPending || waitingForImport) return;
    resetErrors();
    if (!form.name.trim()) return;
    const submittedRevision = draftRevision.current;
    const submittedImports = appliedImports.current;
    const previousAttempt = latestImport.current;
    const importWasPending = previousAttempt?.pending;
    create.mutate(
      { name: form.name, carrot_cost: Number(form.carrot_cost), image_url: importedImageUrl },
      {
        onSuccess: () => {
          if (submittedImports !== appliedImports.current) return;
          const clearDraft = (clearLink: boolean) => {
            draftRevision.current++;
            setForm({ name: "", carrot_cost: "" });
            if (clearLink) setImportUrl("");
            setImportedImageUrl(null);
          };
          const attempt = latestImport.current;
          if (!attempt || (attempt === previousAttempt && !importWasPending)) {
            clearDraft(true);
            return;
          }
          const clearUnlessReplaced = () => {
            if (submittedImports !== appliedImports.current) return;
            if (lastRewardEdit.current > submittedRevision) return;
            const linkUnchanged = draftRevision.current === Math.max(submittedRevision, attempt.revision);
            clearDraft(linkUnchanged);
          };
          if (attempt.pending) {
            setWaitingForImport(true);
            attempt.afterSettled = () => {
              clearUnlessReplaced();
              setWaitingForImport(false);
            };
          } else {
            clearUnlessReplaced();
          }
        },
      }
    );
  };

  const handleUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    resetErrors();
    if (!editing || !editing.name.trim()) return;
    update.mutate(
      { id: editing.id, data: { name: editing.name, carrot_cost: Number(editing.carrot_cost) } },
      { onSuccess: () => setEditing(null) }
    );
  };

  const errors = [
    { operation: "Create", mutation: create, describe: describeError },
    { operation: "Update", mutation: update, describe: describeError },
    { operation: "Delete", mutation: remove, describe: describeError },
    { operation: "Import", mutation: importReward, describe: describeImportError },
  ].filter(({ mutation }) => mutation.isError);

  if (isLoading) return null;

  return (
    <div className="max-w-2xl mx-auto px-6 pt-6 space-y-4">
      <h2 className="text-xl font-extrabold text-gray-800">🎁 Rewards</h2>

      <form onSubmit={handleCreate} onChange={(e) => {
        draftRevision.current++;
        if (e.target !== e.currentTarget.elements.namedItem("importUrl")) {
          lastRewardEdit.current = draftRevision.current;
        }
        resetErrors();
      }} className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 space-y-3">
        <h3 className="font-bold text-gray-700">Add reward</h3>
        <div className="space-y-2 pb-2 border-b border-dashed border-gray-200">
          <div className="flex gap-2">
            <input
              aria-label="Amazon product link"
              name="importUrl"
              className="flex-1 border border-gray-200 rounded-xl px-3 py-2 text-sm"
              placeholder="Amazon product link (optional)"
              value={importUrl}
              onChange={(e) => setImportUrl(e.target.value)}
            />
            <button
              type="button"
              disabled={!importUrl.trim() || importReward.isPending}
              onClick={handleImport}
              className="bg-sky-400 text-white font-bold text-sm rounded-xl px-3 py-2 disabled:opacity-50"
            >
              {importReward.isPending ? "Importing…" : "Import"}
            </button>
          </div>
          {importedImageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={importedImageUrl}
              alt="Imported product"
              className="h-16 w-16 object-cover rounded-xl border border-gray-100"
            />
          )}
        </div>
        <input
          aria-label="New reward name"
          className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
          placeholder="Reward name"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          required
        />
        <input
          aria-label="New reward carrot cost"
          type="number"
          min={1}
          step={1}
          className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
          placeholder="Carrot cost"
          value={form.carrot_cost}
          onChange={(e) => setForm({ ...form, carrot_cost: e.target.value })}
          required
        />
        <button
          type="submit"
          disabled={create.isPending || waitingForImport}
          className="bg-orange-500 text-white font-bold text-sm rounded-xl px-4 py-2 disabled:opacity-50"
        >
          Add reward
        </button>
      </form>

      {errors.map(({ operation, mutation, describe }) => (
        <p key={operation} role="alert" className="text-sm text-red-500">
          {errors.length > 1 && `${operation}: `}
          {describe(mutation.error)}
        </p>
      ))}

      <ul className="space-y-2">
        {rewards.map((reward) => (
          <li key={reward.id} className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
            {editing?.id === reward.id ? (
              <form onSubmit={handleUpdate} onChange={resetErrors} className="space-y-2">
                <input
                  aria-label="Reward name"
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  required
                />
                <input
                  aria-label="Carrot cost"
                  type="number"
                  min={1}
                  step={1}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
                  value={editing.carrot_cost}
                  onChange={(e) => setEditing({ ...editing, carrot_cost: e.target.value })}
                  required
                />
                <div className="flex gap-2">
                  <button type="submit" className="bg-orange-500 text-white font-bold text-sm rounded-xl px-3 py-1.5">
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      resetErrors();
                      setEditing(null);
                    }}
                    className="text-sm text-gray-500 rounded-xl px-3 py-1.5 border border-gray-200"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <div className={`flex items-center gap-3 ${reward.is_active ? "" : "opacity-50"}`}>
                {reward.image_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={reward.image_url}
                    alt=""
                    className="h-12 w-12 object-cover rounded-xl border border-gray-100 flex-shrink-0"
                  />
                )}
                <div className="flex-1">
                  <p className="font-bold text-gray-800">{reward.name}</p>
                  <p className="text-sm text-orange-600">
                    {reward.carrot_cost} 🥕{reward.is_active ? "" : " · inactive"}
                  </p>
                </div>
                <button
                  onClick={() => {
                    resetErrors();
                    setEditing({ id: reward.id, name: reward.name, carrot_cost: String(reward.carrot_cost) });
                  }}
                  className="text-sm text-gray-500 hover:text-gray-700"
                >
                  Edit
                </button>
                <button
                  onClick={() => {
                    resetErrors();
                    update.mutate({ id: reward.id, data: { is_active: !reward.is_active } });
                  }}
                  className="text-sm text-gray-500 hover:text-gray-700"
                >
                  {reward.is_active ? "Deactivate" : "Activate"}
                </button>
                <button
                  onClick={() => {
                    resetErrors();
                    remove.mutate(reward.id);
                  }}
                  className="text-sm text-red-400 hover:text-red-600"
                >
                  Delete
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
