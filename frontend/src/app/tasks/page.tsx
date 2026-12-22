import { AdminDashboardTabs } from "@/components/AdminDashboardTabs";
import { ChoreBunnyLogo } from "@/components/ChoreBunnyLogo";
import { NavBar } from "@/components/NavBar";
import { ReminderSettings } from "@/components/ReminderSettings";

/** Render parent settings (tasks, children, rewards, reminders) under the shared navigation. */
export default function TasksPage() {
  return (
    <div className="min-h-screen" style={{ background: "#FFF8F0" }}>
      <header className="px-5 pt-5 pb-3 flex flex-col items-center gap-3 sm:flex-row sm:justify-between">
        <ChoreBunnyLogo size="sm" />
        <NavBar />
      </header>
      <AdminDashboardTabs />
      <ReminderSettings />
    </div>
  );
}
