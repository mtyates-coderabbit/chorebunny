"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useBonusChores } from "@/hooks/useBonusChores";
import { useChildren } from "@/hooks/useChildren";
import { createBonusChore, deleteBonusChore, updateBonusChore } from "@/lib/api";
import { formatLocalDate } from "@/lib/dates";
import type { BonusChore, BonusChoreCreate, Child } from "@/lib/types";

const CARROT_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

function emptyForm(): BonusChoreCreate {
  return { name: "", carrot_value: 2, chore_date: formatLocalDate(new Date()), child_id: null };
}

function ChoreFields({ value, childOptions, onChange }: {
  value: BonusChoreCreate;
  childOptions: Child[];
  onChange: (value: BonusChoreCreate) => void;
}) {
  return (
    <>
      <input
        aria-label="Bonus chore name"
        className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm"
        placeholder="Bonus chore (e.g. Wash the car)"
        value={value.name}
        onChange={(e) => onChange({ ...value, name: e.target.value })}
        required
      />
      <div className="flex gap-3 flex-wrap">
        <input
          type="date"
          aria-label="Bonus chore date"
          className="border border-gray-200 rounded-xl px-3 py-2 text-sm"
          value={value.chore_date}
          onChange={(e) => e.target.value && onChange({ ...value, chore_date: e.target.value })}
          required
        />
        <select
          aria-label="Bonus chore child"
          className="border border-gray-200 rounded-xl px-3 py-2 text-sm"
          value={value.child_id ?? ""}
          onChange={(e) => onChange({ ...value, child_id: e.target.value ? Number(e.target.value) : null })}
        >
          <option value="">All children</option>
          {childOptions.map((child) => (
            <option key={child.id} value={child.id}>{child.avatar} {child.name}</option>
          ))}
        </select>
        <select
          aria-label="Bonus chore carrots"
          className="border border-gray-200 rounded-xl px-3 py-2 text-sm"
          value={value.carrot_value}
          onChange={(e) => onChange({ ...value, carrot_value: Number(e.target.value) })}
        >
          {CARROT_OPTIONS.map((n) => (
            <option key={n} value={n}>{n} 🥕</option>
          ))}
        </select>
      </div>
    </>
  );
}

/** Parent admin for one-off bonus chores: create for a date and child (or everyone), edit, and delete chores nobody has completed yet. */
export function BonusChoreManager() {
  const qc = useQueryClient();
  const { data: chores = [] } = useBonusChores();
  const { data: children = [] } = useChildren();
  const [form, setForm] = useState<BonusChoreCreate>(emptyForm);
  const [editing, setEditing] = useState<(BonusChoreCreate & { id: number }) | null>(null);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["bonus-chores"] });
  const create = useMutation({
    mutationFn: createBonusChore,
    onSuccess: () => {
      invalidate();
      setForm(emptyForm());
    },
  });
  const update = useMutation({
    mutationFn: ({ id, ...data }: BonusChoreCreate & { id: number }) => updateBonusChore(id, data),
    onSuccess: () => {
      invalidate();
      setEditing(null);
    },
  });
  const remove = useMutation({ mutationFn: deleteBonusChore, onSettled: invalidate });

  const childLabel = (chore: BonusChore) => {
    const child = children.find((c) => c.id === chore.child_id);
    return child ? `${child.avatar} ${child.name}` : "All children";
  };
  const error = create.error ?? update.error ?? remove.error;

  return (
    <div className="max-w-2xl mx-auto px-6 pb-6 space-y-4">
      <h2 className="text-xl font-extrabold text-gray-800">⭐ Bonus chores</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (form.name.trim()) create.mutate(form);
        }}
        className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 space-y-3"
      >
        <ChoreFields value={form} childOptions={children} onChange={setForm} />
        <button
          type="submit"
          disabled={create.isPending}
          className="w-full bg-sky-400 hover:bg-sky-500 text-white font-bold py-2 rounded-xl transition-colors disabled:opacity-50"
        >
          Add bonus chore
        </button>
      </form>

      {error && <p role="alert" className="text-sm text-red-500">{error.message}</p>}

      <ul className="space-y-2">
        {chores.length === 0 && <li className="text-gray-400 text-sm">No bonus chores yet.</li>}
        {chores.map((chore) =>
          editing?.id === chore.id ? (
            <li key={chore.id}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (editing.name.trim()) update.mutate(editing);
                }}
                className="bg-white rounded-xl px-4 py-3 shadow-sm border border-sky-200 space-y-2"
              >
                <ChoreFields value={editing} childOptions={children} onChange={(value) => setEditing({ ...value, id: chore.id })} />
                <div className="flex gap-2">
                  <button type="submit" disabled={update.isPending} className="flex-1 bg-sky-400 text-white font-bold py-1.5 rounded-xl text-sm disabled:opacity-50">
                    Save
                  </button>
                  <button type="button" onClick={() => setEditing(null)} className="px-4 py-1.5 rounded-xl text-sm text-gray-500 bg-gray-100">
                    Cancel
                  </button>
                </div>
              </form>
            </li>
          ) : (
            <li key={chore.id} className="flex items-center gap-3 bg-white rounded-xl px-4 py-3 shadow-sm border border-gray-100">
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-gray-800 text-sm">{chore.name}</p>
                <p className="text-xs text-gray-400">
                  {chore.chore_date} · {childLabel(chore)}
                  {chore.completed_child_ids.length > 0 && (
                    <> · Done by {chore.completed_child_ids.map((id) => children.find((c) => c.id === id)?.avatar ?? "?").join(" ")}</>
                  )}
                </p>
              </div>
              <span className="text-sm text-orange-600 font-semibold">{chore.carrot_value} 🥕</span>
              <button
                onClick={() => {
                  update.reset();
                  setEditing({ id: chore.id, name: chore.name, carrot_value: chore.carrot_value, chore_date: chore.chore_date, child_id: chore.child_id });
                }}
                className="text-xs px-2 py-1 rounded-lg font-medium bg-gray-100 text-gray-500 hover:bg-gray-200"
              >
                Edit
              </button>
              <button
                onClick={() => remove.mutate(chore.id)}
                disabled={chore.completed_child_ids.length > 0 || remove.isPending}
                title={chore.completed_child_ids.length > 0 ? "Completed chores stay in history" : "Delete"}
                aria-label={`Delete ${chore.name}`}
                className="text-red-400 hover:text-red-600 text-lg leading-none disabled:opacity-30 disabled:cursor-not-allowed"
              >
                ×
              </button>
            </li>
          )
        )}
      </ul>
    </div>
  );
}
