import { AchievementsView } from "@/components/AchievementsView";
import { ChoreBunnyLogo } from "@/components/ChoreBunnyLogo";
import { NavBar } from "@/components/NavBar";

/** Render the achievements page under the shared navigation. */
export default function AchievementsPage() {
  return (
    <div className="min-h-screen" style={{ background: "#FFF8F0" }}>
      <header className="px-5 pt-5 pb-3 flex flex-col items-center gap-3 sm:flex-row sm:justify-between">
        <ChoreBunnyLogo size="sm" />
        <NavBar />
      </header>
      <h1 className="px-5 pb-2 text-2xl font-extrabold text-gray-800">🏅 Achievements</h1>
      <AchievementsView />
    </div>
  );
}
