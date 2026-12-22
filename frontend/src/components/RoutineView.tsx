"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { formatLocalDate } from "@/lib/dates";
import Link from "next/link";
import type { UnlockedAchievement } from "@/lib/types";
import { useBalance } from "@/hooks/useBalance";
import { useChildren } from "@/hooks/useChildren";
import { useSelectedChild } from "@/hooks/useSelectedChild";
import { useCompletions } from "@/hooks/useCompletions";
import { useStreaks } from "@/hooks/useStreaks";
import { useTasks } from "@/hooks/useTasks";
import { useToggleCompletion } from "@/hooks/useToggleCompletion";
import { AchievementUnlockOverlay } from "./AchievementUnlockOverlay";
import { CarrotCounter } from "./CarrotCounter";
import { CelebrationOverlay } from "./CelebrationOverlay";
import { ChildPicker } from "./ChildPicker";
import { ChoreBunnyLogo } from "./ChoreBunnyLogo";
import { NavBar } from "./NavBar";
import { RabbitMascot } from "./RabbitMascot";
import { GoalsPanel } from "./GoalsPanel";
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
 * Show the selected routine's tasks and carrot progress for the selected date.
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
  const selectedChildRef = useRef<number | null>(null);
  const dateInputRef = useRef<HTMLInputElement>(null);

  const {
    data: childrenData,
    isSuccess: childrenLoaded,
    isError: childrenError,
    refetch: retryChildren,
  } = useChildren();
  const children = childrenData ?? [];
  const [activeChildId, selectChild] = useSelectedChild(childrenData);
  useEffect(() => {
    selectedChildRef.current = activeChildId;
  }, [activeChildId]);
  const needsChildSelection = childrenLoaded && children.length > 0 && activeChildId === null;
  const canShowProgress = childrenLoaded && !needsChildSelection;
  const { data: tasks = [], isLoading: tasksLoading } = useTasks(routine, activeChildId ?? undefined);
  const { data: completions = [], isLoading: completionsLoading } = useCompletions(
    date,
    routine,
    activeChildId ?? undefined,
    canShowProgress
  );
  const toggle = useToggleCompletion(date, activeChildId ?? undefined);
  const { data: balance } = useBalance(activeChildId ?? undefined);
  const { data: streak, isError: streakError } = useStreaks(routine, activeChildId ?? undefined);

  const currentStreak = activeChildId !== null ? streak?.current_streak ?? 0 : 0;
  const completedIds = new Set(completions.map((c) => c.task_id));
  const completedCount = tasks.filter((t) => completedIds.has(t.id)).length;
  const totalCount = tasks.length;
  const percent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const totalCarrots = tasks.reduce((s, t) => s + t.carrot_value, 0);
  const earnedCarrots = tasks
    .filter((t) => completedIds.has(t.id))
    .reduce((s, t) => s + t.carrot_value, 0);

  const isLoading = !childrenLoaded || tasksLoading || completionsLoading;

  const handleToggle = (taskId: number, opener: HTMLButtonElement) => {
    const wasCompleted = completedIds.has(taskId);
    toggle.mutate(
      { taskId },
      {
        onSuccess: (data) => {
          // The request still updates completions if the family switches children while it is pending.
          if (selectedChildRef.current !== activeChildId) return;
          if (!wasCompleted && completedCount + 1 === totalCount && celebratedDate !== date) {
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
        <div className="w-full flex flex-col-reverse items-center gap-2 mb-3 sm:flex-row sm:justify-between">
          <Link
            href={`/${other}?date=${date}`}
            className="flex items-center min-h-11 text-sm font-semibold text-orange-500 hover:text-orange-600 bg-white rounded-xl px-3 py-2 shadow-sm border border-orange-100"
          >
            {other === "morning" ? "☀️" : "🌙"} Switch to {other}
          </Link>
          <NavBar />
        </div>
        <ChoreBunnyLogo size="lg" />
        <h1 className="text-2xl font-extrabold text-gray-800 capitalize mt-3">
          {routine === "morning" ? "☀️" : "🌙"} {routine} routine
        </h1>
        <div className="flex items-center justify-center gap-3 mt-1">
          <button
            onClick={() => router.push(`/${routine}?date=${offsetDate(date, -1)}`)}
            className="flex items-center justify-center min-w-11 min-h-11 rounded-xl bg-white border border-orange-200 shadow-sm text-orange-500 hover:bg-orange-50 hover:text-orange-600 text-2xl font-bold leading-none"
            aria-label="Previous day"
          >
            <span aria-hidden="true">‹</span>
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
            className="flex items-center justify-center min-w-11 min-h-11 rounded-xl bg-white border border-orange-200 shadow-sm text-orange-500 hover:bg-orange-50 hover:text-orange-600 text-2xl font-bold leading-none disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white"
            aria-label="Next day"
          >
            <span aria-hidden="true">›</span>
          </button>
        </div>
        {children.length > 0 && (
          <p className="mt-1 text-sm font-semibold" style={{ color: "#F97316" }}>
            {activeChildId !== null && streakError
              ? "Streak unavailable"
              : currentStreak > 0
                ? `🔥 ${currentStreak}-day streak`
                : "🔥 Start a streak today!"}
          </p>
        )}
      </header>

      {/* Child switcher */}
      {children.length > 0 && (
        <ChildPicker
          childList={children}
          selectedId={activeChildId}
          onSelect={(id) => {
            if (selectedChildRef.current === id) return;
            selectedChildRef.current = id;
            selectChild(id);
            setUnlockQueue([]);
          }}
          className="px-5 pb-1 justify-center"
        />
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
              onToggle={(event) => handleToggle(task.id, event.currentTarget)}
              isPending={toggle.isPending}
            />
          ))
        )}
      </main>

      {canShowProgress && activeChildId !== null && <RewardsPanel key={`rewards-${activeChildId}`} childId={activeChildId} />}
      {canShowProgress && activeChildId !== null && <GoalsPanel key={`goals-${activeChildId}`} childId={activeChildId} />}
    </div>
  );
}
