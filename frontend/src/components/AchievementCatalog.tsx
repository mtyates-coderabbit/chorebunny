interface AchievementDefinition {
  key: string;
  name: string;
  description: string;
  icon: string;
}

const CATALOG: AchievementDefinition[] = [
  { key: "first_chore", name: "First Chore", description: "Complete your first chore.", icon: "🌱" },
  { key: "first_full_routine", name: "First Full Routine", description: "Complete every chore in a routine.", icon: "🌟" },
  { key: "7_day_streak", name: "7-Day Streak", description: "Complete all your chores for seven days in a row.", icon: "🔥" },
  { key: "30_day_streak", name: "30-Day Streak", description: "Complete all your chores for thirty days in a row.", icon: "🏆" },
  { key: "perfect_week", name: "Perfect Week", description: "Complete both routines for seven days in a row.", icon: "🌈" },
  { key: "100_carrots", name: "100 Carrots Earned", description: "Earn one hundred carrots.", icon: "🥕" },
];

/** Explain every seeded achievement definition and how a child earns it, independent of any child's unlock progress. */
export function AchievementCatalog() {
  return (
    <div className="max-w-2xl mx-auto px-6 pt-6 space-y-4">
      <h2 className="text-xl font-extrabold text-gray-800">📖 Achievement catalog</h2>
      <div className="grid sm:grid-cols-2 gap-3" role="list">
        {CATALOG.map((achievement) => (
          <div
            key={achievement.key}
            role="listitem"
            className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex items-start gap-3"
          >
            <span className="text-2xl shrink-0">{achievement.icon}</span>
            <div>
              <p className="font-bold text-gray-800 text-sm">{achievement.name}</p>
              <p className="text-xs text-gray-400">{achievement.description}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
