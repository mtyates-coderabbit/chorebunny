import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createAdjustment, fetchAdjustments } from "@/lib/api";

/** Fetch a child's most recent manual carrot adjustments. */
export function useAdjustments(childId: number) {
  return useQuery({ queryKey: ["adjustments", childId], queryFn: () => fetchAdjustments(childId) });
}

/** Add or deduct carrots for a child, refreshing their ledger, balance and achievements. */
export function useCreateAdjustment(childId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ amount, reason }: { amount: number; reason: string }) => createAdjustment(childId, amount, reason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["adjustments", childId] });
      qc.invalidateQueries({ queryKey: ["balance"] });
      qc.invalidateQueries({ queryKey: ["achievements"] });
    },
  });
}
