"use client";

import { usePayouts } from "@/hooks/usePayouts";

/** Show a child's most recent allowance payout, or nothing if they have never been paid out. */
export function LastPayout({ childId }: { childId: number }) {
  const { data } = usePayouts(childId, 1);
  const last = data?.payouts[0];
  if (!last) return null;
  const when = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(last.payout_date + "T00:00:00"));
  return (
    <p className="mt-0.5 text-xs font-semibold text-green-700">
      💵 Last payout: ${last.dollars.toFixed(2)} on {when}
    </p>
  );
}
