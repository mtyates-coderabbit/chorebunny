import { ChoreBunnyLogo } from "@/components/ChoreBunnyLogo";
import { NavBar } from "@/components/NavBar";
import { WeeklySummaryView } from "@/components/WeeklySummaryView";

/** Render the weekly summary page under the shared navigation. */
export default function WeeklyPage() {
  return (
    <div className="min-h-screen" style={{ background: "#FFF8F0" }}>
      <header className="px-5 pt-5 pb-3 flex flex-col items-center gap-3 sm:flex-row sm:justify-between">
        <ChoreBunnyLogo size="sm" />
        <NavBar />
      </header>
      <WeeklySummaryView />
    </div>
  );
}
