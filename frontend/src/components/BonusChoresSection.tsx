"use client";

import { useBonusChores, useToggleBonusChore } from "@/hooks/useBonusChores";
import type { UnlockedAchievement } from "@/lib/types";

interface Props {
  childId: number;
  date: string;
  onUnlocked: (unlocks: UnlockedAchievement[], opener: HTMLButtonElement) => void;
}

/** List the selected child's bonus chores for a date with completion toggles; renders nothing when there are none. */
export function BonusChoresSection({ childId, date, onUnlocked }: Props) {
  const { data: chores = [] } = useBonusChores(date, childId);
  const toggle = useToggleBonusChore(childId);

  if (chores.length === 0) return null;

  return (
    <section aria-label="Bonus chores" className="px-5 pb-6 flex flex-col gap-3">
      <h2 className="font-extrabold text-gray-700">⭐ Bonus chores</h2>
      {chores.map((chore) => {
        const done = chore.completed_child_ids.includes(childId);
        return (
          <button
            key={chore.id}
            aria-pressed={done}
            disabled={toggle.isPending}
            onClick={(event) => {
              const opener = event.currentTarget;
              toggle.mutate(chore.id, { onSuccess: (result) => onUnlocked(result.newly_unlocked, opener) });
            }}
            className={`w-full text-left rounded-2xl p-4 flex items-center gap-4 shadow-sm border-2 border-dashed transition-all ${
              done ? "bg-green-100 border-green-300" : "bg-white border-sky-200 hover:border-sky-300"
            } ${toggle.isPending ? "opacity-60" : ""}`}
          >
            <span className="text-2xl">{done ? "✅" : "⭐"}</span>
            <span className={`flex-1 font-bold ${done ? "text-green-700 line-through" : "text-gray-800"}`}>{chore.name}</span>
            <span className="text-sm font-semibold text-orange-600">+{chore.carrot_value} 🥕</span>
          </button>
        );
      })}
      {toggle.isError && (
        <p role="alert" className="text-sm text-red-500">Couldn&apos;t update that bonus chore. Please try again.</p>
      )}
    </section>
  );
}
