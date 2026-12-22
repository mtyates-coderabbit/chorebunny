import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { approveCompletion, fetchPendingCompletions, rejectCompletion } from "@/lib/api";

/** Fetch completions awaiting a parent check. */
export function usePendingCompletions() {
  return useQuery({ queryKey: ["pending-completions"], queryFn: fetchPendingCompletions });
}

/** Approve or reject pending completions, refreshing everything carrots and progress feed into. */
export function useResolveCompletion() {
  const qc = useQueryClient();
  const onSettled = () => {
    for (const key of ["pending-completions", "completions", "summary", "balance", "goals", "streaks"]) {
      qc.invalidateQueries({ queryKey: [key] });
    }
  };
  const approve = useMutation({ mutationFn: (id: number) => approveCompletion(id), onSettled });
  const reject = useMutation({ mutationFn: (id: number) => rejectCompletion(id), onSettled });
  return { approve, reject };
}
