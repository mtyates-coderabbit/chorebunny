import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchBonusChores, toggleBonusChore } from "@/lib/api";

/** Fetch bonus chores, optionally for one date and/or those open to one child. */
export function useBonusChores(date?: string, childId?: number) {
  return useQuery({
    queryKey: ["bonus-chores", date ?? null, childId ?? null],
    queryFn: () => fetchBonusChores(date, childId),
  });
}

/** Complete or undo a bonus chore for a child, refreshing chores, balance and goals. */
export function useToggleBonusChore(childId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => toggleBonusChore(id, childId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bonus-chores"] });
      qc.invalidateQueries({ queryKey: ["balance"] });
      qc.invalidateQueries({ queryKey: ["goals"] });
    },
  });
}
