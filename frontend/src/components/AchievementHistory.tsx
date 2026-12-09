"use client";

import { useAchievements } from "@/hooks/useAchievements";
import { useChildren } from "@/hooks/useChildren";
import type { Child } from "@/lib/types";

/** Format an ISO datetime as an en-US short month, day, and year, matching the child achievements view. */
function formatUnlockDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(new Date(iso));
}

interface ChildAchievementHistoryRowProps {
  child: Child;
}

/** Show one child's unlocked achievements sorted most recent first, with loading, error, and empty states. */
function ChildAchievementHistoryRow({ child }: ChildAchievementHistoryRowProps) {
  const { data: achievements = [], isLoading, isError } = useAchievements(child.id);

  const unlocked = achievements
    .filter((achievement) => achievement.unlocked && achievement.unlocked_at)
    .sort((a, b) => new Date(b.unlocked_at as string).getTime() - new Date(a.unlocked_at as string).getTime());

  return (
    <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 space-y-2">
      <h3 className="font-bold text-gray-700">
        {child.avatar} {child.name}
      </h3>
      {isLoading ? (
        <p className="text-sm text-gray-400">Loading achievements...</p>
      ) : isError ? (
        <p role="alert" className="text-sm text-gray-400">
          Unable to load achievements.
        </p>
      ) : unlocked.length === 0 ? (
        <p className="text-sm text-gray-400">No achievements yet</p>
      ) : (
        <ul className="space-y-2">
          {unlocked.map((achievement) => (
            <li key={achievement.id} className="flex items-center gap-3">
              <span className="text-2xl shrink-0">{achievement.icon}</span>
              <div className="flex-1">
                <p className="font-semibold text-gray-800 text-sm">{achievement.name}</p>
                <p className="text-xs text-gray-400">{achievement.description}</p>
              </div>
              <span className="text-xs text-gray-400 shrink-0">
                {formatUnlockDate(achievement.unlocked_at as string)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Parent admin section listing every child's unlocked achievements and unlock dates, most recent first. */
export function AchievementHistory() {
  const { data: children = [], isLoading, isError } = useChildren();

  if (isLoading) return null;

  return (
    <div className="max-w-2xl mx-auto px-6 pt-6 space-y-4">
      <h2 className="text-xl font-extrabold text-gray-800">🏆 Achievement history</h2>
      {isError ? (
        <p role="alert" className="text-gray-400 text-sm">
          Unable to load children.
        </p>
      ) : children.length === 0 ? (
        <p className="text-gray-400 text-sm">Add a child to see their achievement history.</p>
      ) : (
        <div className="space-y-4">
          {children.map((child) => (
            <ChildAchievementHistoryRow key={child.id} child={child} />
          ))}
        </div>
      )}
    </div>
  );
}
