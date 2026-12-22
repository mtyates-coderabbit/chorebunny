"use client";

import { useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { formatLocalDate, weekdayOf } from "@/lib/dates";
import Link from "next/link";
import type { UnlockedAchievement } from "@/lib/types";
import { useBalance } from "@/hooks/useBalance";
import { useChildren } from "@/hooks/useChildren";
import { useCompletions } from "@/hooks/useCompletions";
import { useStreaks } from "@/hooks/useStreaks";
import { useTasks } from "@/hooks/useTasks";
import { useToggleCompletion } from "@/hooks/useToggleCompletion";
import { AchievementUnlockOverlay } from "./AchievementUnlockOverlay";
import { BonusChoresSection } from "./BonusChoresSection";
import { CarrotCounter } from "./CarrotCounter";
import { CelebrationOverlay } from "./CelebrationOverlay";
import { ChoreBunnyLogo } from "./ChoreBunnyLogo";
import { RabbitMascot } from "./RabbitMascot";
import { GoalsPanel } from "./GoalsPanel";
import { LastPayout } from "./LastPayout";
import { RewardsPanel } from "./RewardsPanel";
import { TaskCard } from "./TaskCard";

interface Props {
  routine: "morning" | "evening";
}

function offsetDate(dateStr: string, days: number): string {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + days);
  return formatLocalDate(d);
}

/**
 * Show the selected routine's tasks scheduled on the selected date's weekday, with carrot progress.
 * Defaults to today; date can be changed via ?date=YYYY-MM-DD in the URL.
 * Task clicks toggle completion; a successful final-task toggle triggers a
 * celebration at most once for the selected date until another date is celebrated.
 * Newly unlocked achievements from a toggle on today’s routine are queued and shown
 * one at a time, never replayed on remount since the queue is only ever
 * appended to from a toggle mutation's own success callback.
 */
export function RoutineView({ routine }: Props) {
  const router = useRouter();
  const params = useSearchParams();
  const today = formatLocalDate(new Date());
  const rawDate = params.get("date") ?? today;
  const isValidDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
    && !rawDate.startsWith("0000")
    && formatLocalDate(new Date(rawDate + "T00:00:00")) === rawDate;
  const date = !isValidDate || rawDate > today ? today : rawDate;
  const isToday = date === today;

  const [celebratedDate, setCelebratedDate] = useState<string | null>(null);
  const [showCelebrationDate, setShowCelebrationDate] = useState<string | null>(null);
  const [unlockQueue, setUnlockQueue] = useState<UnlockedAchievement[]>([]);
  const [overlayOpener, setOverlayOpener] = useState<HTMLButtonElement>();
  const [activeChildId, setActiveChildId] = useState<number | null>(null);
  const selectedChildRef = useRef<number | null>(null);
  const dateInputRef = useRef<HTMLInputElement>(null);

  const {
    data: children = [],
    isSuccess: childrenLoaded,
    isError: childrenError,
    refetch: retryChildren,
  } = useChildren();
  const needsChildSelection = childrenLoaded && children.length > 0 && activeChildId === null;
  const canShowProgress = childrenLoaded && !needsChildSelection;
  const { data: routineTasks = [], isLoading: tasksLoading } = useTasks(routine, activeChildId ?? undefined);
  const tasks = routineTasks.filter((t) => t.active_days.includes(weekdayOf(date)));
  const { data: completions = [], isLoading: completionsLoading } = useCompletions(
    date,
    routine,
    activeChildId ?? undefined,
    canShowProgress
  );
  const toggle = useToggleCompletion(date, activeChildId ?? undefined);
  const { data: balance } = useBalance(activeChildId ?? undefined);
  const { data: streak, isError: streakError } = useStreaks(routine, activeChildId ?? undefined);

  const completedIds = new Set(completions.filter((c) => c.status === "approved").map((c) => c.task_id));
  const awaitingIds = new Set(completions.filter((c) => c.status === "pending").map((c) => c.task_id));
  const completedCount = tasks.filter((t) => completedIds.has(t.id)).length;
  const totalCount = tasks.length;
  const percent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const totalCarrots = tasks.reduce((s, t) => s + t.carrot_value, 0);
  const earnedCarrots = tasks
    .filter((t) => completedIds.has(t.id))
    .reduce((s, t) => s + t.carrot_value, 0);

  const isLoading = !childrenLoaded || tasksLoading || completionsLoading;

  const handleToggle = (taskId: number, opener: HTMLButtonElement) => {
    const wasCompleted = completedIds.has(taskId) || awaitingIds.has(taskId);
    toggle.mutate(
      { taskId },
      {
        onSuccess: (data) => {
          // The request still updates completions if the family switches children while it is pending.
          if (selectedChildRef.current !== activeChildId) return;
          const approved = data.completion?.status !== "pending";
          if (!wasCompleted && approved && completedCount + 1 === totalCount && celebratedDate !== date) {
            setOverlayOpener(opener);
            setCelebratedDate(date);
            setShowCelebrationDate(date);
          }
          if (isToday && data.newly_unlocked.length > 0) {
            setOverlayOpener(opener);
            setUnlockQueue((queue) => [...queue, ...data.newly_unlocked]);
          }
        },
      }
    );
  };

  const achievement = isToday ? unlockQueue[0] : undefined;
  const other = routine === "morning" ? "evening" : "morning";

  return (
    <div className="min-h-screen" style={{ background: "#FFF8F0" }}>
      {!achievement && showCelebrationDate === date && (
        <CelebrationOverlay
          opener={overlayOpener}
          earned={earnedCarrots}
          total={totalCarrots}
          onDismiss={() => setShowCelebrationDate(null)}
        />
      )}

      {achievement && (
        <AchievementUnlockOverlay
          key={achievement.id}
          achievement={achievement}
          opener={overlayOpener}
          onDismiss={() => setUnlockQueue((queue) => queue.slice(1))}
        />
      )}

      {/* Header */}
      <header className="px-5 pt-5 pb-2 flex flex-col items-center text-center">
        <div className="flex gap-2 self-end mb-3">
          <Link
            href={`/${other}?date=${date}`}
            className="text-sm font-semibold text-orange-400 hover:text-orange-600 bg-white rounded-xl px-3 py-2 shadow-sm border border-orange-100"
          >
            {other === "morning" ? "☀️" : "🌙"} {other}
          </Link>
          <Link
            href="/tasks"
            aria-label="Task settings"
            className="text-sm font-semibold text-gray-400 hover:text-gray-600 bg-white rounded-xl px-3 py-2 shadow-sm border border-gray-100"
          >
            ⚙️
          </Link>
          <Link
            href="/metrics"
            aria-label="Metrics"
            className="text-sm font-semibold text-gray-400 hover:text-gray-600 bg-white rounded-xl px-3 py-2 shadow-sm border border-gray-100"
          >
            📊
          </Link>
          <Link
            href="/weekly"
            aria-label="Weekly summary"
            className="text-sm font-semibold text-gray-400 hover:text-gray-600 bg-white rounded-xl px-3 py-2 shadow-sm border border-gray-100"
          >
            📅
          </Link>
          <Link
            href="/achievements"
            aria-label="Achievements"
            className="text-sm font-semibold text-gray-400 hover:text-gray-600 bg-white rounded-xl px-3 py-2 shadow-sm border border-gray-100"
          >
            🏅
          </Link>
        </div>
        <ChoreBunnyLogo size="lg" />
        <h1 className="text-2xl font-extrabold text-gray-800 capitalize mt-3">
          {routine === "morning" ? "☀️" : "🌙"} {routine} routine
        </h1>
        <div className="flex items-center justify-center gap-2 mt-0.5">
          <button
            onClick={() => router.push(`/${routine}?date=${offsetDate(date, -1)}`)}
            className="text-orange-300 hover:text-orange-500 text-lg leading-none px-1"
            aria-label="Previous day"
          >
            ‹
          </button>
          <div className="flex flex-col items-center gap-1">
            <button
              onClick={() => {
                const input = dateInputRef.current;
                if (!input) return;
                try {
                  if (typeof input.showPicker === "function") {
                    input.showPicker();
                    return;
                  }
                } catch {
                  input.focus();
                  return;
                }
                input.focus();
              }}
              className="text-sm font-medium rounded-xl px-2 py-1 hover:bg-orange-50"
              style={{ color: "#C4956A" }}
            >
              {isToday
                ? "Today"
                : new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" }).format(new Date(date + "T00:00:00"))}
              {canShowProgress && ` · ${completedCount}/${totalCount} done`}
              {" "}<span className="sr-only">Choose date</span>
            </button>
            <input
              ref={dateInputRef}
              type="date"
              value={date}
              max={today}
              onChange={(e) => {
                if (e.target.value && e.target.validity.valid) router.push(`/${routine}?date=${e.target.value}`);
              }}
              aria-label="Choose date"
              className="rounded-xl border border-orange-100 bg-white px-2 py-1 text-sm text-gray-700"
            />
          </div>
          <button
            onClick={() => router.push(`/${routine}?date=${offsetDate(date, 1)}`)}
            disabled={isToday}
            className="text-orange-300 hover:text-orange-500 text-lg leading-none px-1 disabled:opacity-20 disabled:cursor-not-allowed"
            aria-label="Next day"
          >
            ›
          </button>
        </div>
        {children.length > 0 && (
          <p className="mt-1 text-sm font-semibold" style={{ color: "#F97316" }}>
            {activeChildId !== null && streakError
              ? "Streak unavailable"
              : `🔥 ${activeChildId !== null ? streak?.current_streak ?? 0 : 0}-day streak`}
          </p>
        )}
      </header>

      {/* Child switcher */}
      {children.length > 0 && (
        <div className="px-5 pb-1 flex gap-2 flex-wrap justify-center">
          {children.map((child) => (
            <button
              key={child.id}
              onClick={() => {
                if (selectedChildRef.current === child.id) return;
                selectedChildRef.current = child.id;
                setActiveChildId(child.id);
                setUnlockQueue([]);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm font-semibold border transition-colors ${
                activeChildId === child.id
                  ? "text-white border-transparent"
                  : "bg-white text-gray-600 border-gray-200 hover:border-orange-300"
              }`}
              style={activeChildId === child.id ? { backgroundColor: child.color, borderColor: child.color } : undefined}
            >
              <span>{child.avatar}</span>
              {child.name}
            </button>
          ))}
        </div>
      )}

      {/* Mascot + carrot counter */}
      {canShowProgress && (
        <div className="px-5 py-2 flex flex-col items-center">
          <RabbitMascot percent={percent} routine={routine} />
          <CarrotCounter earned={earnedCarrots} total={totalCarrots} />
          {activeChildId !== null && balance && (
            <p className="mt-1 text-sm font-semibold" style={{ color: "#C4956A" }}>
              🏦 {balance.current_balance} 🥕 saved = ${balance.dollar_value.toFixed(2)}
            </p>
          )}
          {activeChildId !== null && <LastPayout key={`payout-${activeChildId}`} childId={activeChildId} />}
        </div>
      )}

      {/* Task list */}
      <main className="px-5 pb-8 flex flex-col gap-3">
        {childrenError ? (
          <div role="alert" className="text-center py-10 text-gray-400">
            <p className="font-semibold text-base">Unable to load children. Please try again.</p>
            <button
              onClick={() => retryChildren()}
              className="mt-2 text-orange-400 underline"
            >
              Retry
            </button>
          </div>
        ) : needsChildSelection ? (
          <div className="text-center py-10 text-gray-400">
            <p className="text-3xl mb-2">👆</p>
            <p className="font-semibold text-base">Select a child to start</p>
          </div>
        ) : isLoading ? (
          <div className="text-center py-10 text-gray-400 text-lg font-semibold">
            Loading...
          </div>
        ) : tasks.length === 0 && routineTasks.length > 0 ? (
          <div className="text-center py-10 text-gray-400">
            <p className="text-3xl mb-2">🌤️</p>
            <p className="font-semibold text-base">Nothing scheduled for this day</p>
          </div>
        ) : tasks.length === 0 ? (
          <div className="text-center py-10 text-gray-400">
            No tasks yet — add some in{" "}
            <Link href="/tasks" className="text-orange-400 underline">
              Settings
            </Link>
            !
          </div>
        ) : (
          tasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              isCompleted={completedIds.has(task.id)}
              awaitingApproval={awaitingIds.has(task.id)}
              onToggle={(event) => handleToggle(task.id, event.currentTarget)}
              isPending={toggle.isPending}
            />
          ))
        )}
      </main>

      {canShowProgress && activeChildId !== null && (
        <BonusChoresSection
          key={`bonus-${activeChildId}`}
          childId={activeChildId}
          date={date}
          onUnlocked={(unlocks, opener) => {
            if (!isToday || unlocks.length === 0) return;
            setOverlayOpener(opener);
            setUnlockQueue((queue) => [...queue, ...unlocks]);
          }}
        />
      )}
      {canShowProgress && activeChildId !== null && <RewardsPanel key={`rewards-${activeChildId}`} childId={activeChildId} />}
      {canShowProgress && activeChildId !== null && <GoalsPanel key={`goals-${activeChildId}`} childId={activeChildId} />}
    </div>
  );
}
