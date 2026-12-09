"use client";

import { useEffect, useRef } from "react";
import type { UnlockedAchievement } from "@/lib/types";

interface Props {
  achievement: UnlockedAchievement;
  onDismiss: () => void;
}

/** Celebratory overlay shown once per newly unlocked achievement, with a confetti burst that fires only on mount. */
export function AchievementUnlockOverlay({ achievement, onDismiss }: Props) {
  const fired = useRef(false);

  useEffect(() => {
    if (fired.current) return;
    fired.current = true;

    import("canvas-confetti").then(({ default: confetti }) => {
      confetti({
        particleCount: 100,
        spread: 70,
        origin: { y: 0.5 },
        colors: ["#F97316", "#4ADE80", "#7DD3FC", "#FACC15"],
      });
    });
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
      onClick={onDismiss}
    >
      <div
        className="bg-white rounded-2xl p-8 mx-6 flex flex-col items-center gap-4 shadow-2xl max-w-sm w-full border"
        style={{ borderColor: "#F97316" }}
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-sm font-bold uppercase tracking-wide" style={{ color: "#F97316" }}>
          Achievement unlocked!
        </p>
        <div className="text-7xl animate-bounce">{achievement.icon}</div>
        <h2 className="text-2xl font-extrabold text-gray-800 text-center">
          {achievement.name}
        </h2>
        {achievement.description && (
          <p className="text-sm text-gray-500 text-center">{achievement.description}</p>
        )}
        <button
          onClick={onDismiss}
          className="mt-2 bg-orange-500 hover:bg-orange-600 text-white font-bold py-3 px-8 rounded-xl text-lg transition-colors active:scale-95"
        >
          Woohoo! 🎉
        </button>
      </div>
    </div>
  );
}
