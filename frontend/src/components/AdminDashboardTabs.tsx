"use client";

import { useRef, useState } from "react";
import { AchievementCatalog } from "@/components/AchievementCatalog";
import { AchievementHistory } from "@/components/AchievementHistory";
import { ApprovalQueue } from "@/components/ApprovalQueue";
import { BonusChoreManager } from "@/components/BonusChoreManager";
import { CarrotBank } from "@/components/CarrotBank";
import { ChildManager } from "@/components/ChildManager";
import { RedemptionQueue } from "@/components/RedemptionQueue";
import { RewardManager } from "@/components/RewardManager";
import { TaskManager } from "@/components/TaskManager";

const TABS = [
  { id: "children", label: "👧 Children" },
  { id: "tasks", label: "⚙️ Tasks & Routines" },
  { id: "rewards", label: "🎁 Rewards" },
  { id: "achievements", label: "🏆 Achievements" },
] as const;

type TabId = (typeof TABS)[number]["id"];

/** Switch between the Children, Tasks & Routines, Rewards, and Achievements admin sections, keeping every section mounted so in-progress state survives a tab switch. */
export function AdminDashboardTabs() {
  const [activeTab, setActiveTab] = useState<TabId>("children");
  const tabButtons = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});

  return (
    <div>
      <div role="tablist" className="px-6 pt-4 flex gap-2 flex-wrap">
        {TABS.map((tab, index) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            tabIndex={activeTab === tab.id ? 0 : -1}
            ref={(button) => {
              tabButtons.current[tab.id] = button;
            }}
            onClick={() => setActiveTab(tab.id)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;

              event.preventDefault();
              const direction = event.key === "ArrowLeft" ? -1 : 1;
              const nextTab = TABS[(index + direction + TABS.length) % TABS.length];
              setActiveTab(nextTab.id);
              tabButtons.current[nextTab.id]?.focus();
            }}
            className={`px-4 py-2 rounded-xl text-sm font-semibold border transition-colors ${
              activeTab === tab.id
                ? "bg-orange-500 text-white border-orange-500"
                : "bg-white text-gray-600 border-gray-200 hover:border-orange-300"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" aria-label="Children" data-testid="panel-children" hidden={activeTab !== "children"}>
        <ChildManager />
        <CarrotBank />
      </div>
      <div role="tabpanel" aria-label="Tasks & Routines" data-testid="panel-tasks" hidden={activeTab !== "tasks"}>
        <TaskManager />
        <BonusChoreManager />
      </div>
      <div role="tabpanel" aria-label="Rewards" data-testid="panel-rewards" hidden={activeTab !== "rewards"}>
        <RewardManager />
        <ApprovalQueue />
        <RedemptionQueue />
      </div>
      <div role="tabpanel" aria-label="Achievements" data-testid="panel-achievements" hidden={activeTab !== "achievements"}>
        <AchievementCatalog />
        <AchievementHistory />
      </div>
    </div>
  );
}
