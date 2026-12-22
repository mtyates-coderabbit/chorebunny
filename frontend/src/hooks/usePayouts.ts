import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createPayout, fetchPayouts } from "@/lib/api";

/** Fetch a child's recent payouts and lifetime totals. */
export function usePayouts(childId: number, limit = 5) {
  return useQuery({ queryKey: ["payouts", childId, limit], queryFn: () => fetchPayouts(childId, limit) });
}

/** Record a payout for a child, refreshing their payout history and balance. */
export function useCreatePayout(childId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ carrots, note }: { carrots: number; note: string }) => createPayout(childId, carrots, note),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["payouts", childId] });
      qc.invalidateQueries({ queryKey: ["balance"] });
    },
  });
}
