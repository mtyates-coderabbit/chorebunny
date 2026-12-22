import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchParentLock } from "@/lib/api";

/** Fetch the parent PIN lock status and refetch when the current unlock or lockout expires. */
export function useParentLock() {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["parent-lock"], queryFn: fetchParentLock });
  const expiry = query.data?.unlocked_until ?? query.data?.locked_until;

  useEffect(() => {
    if (!expiry) return;
    const timer = setTimeout(
      () => void qc.invalidateQueries({ queryKey: ["parent-lock"] }),
      Math.max(0, Date.parse(expiry) - Date.now()) + 500,
    );
    return () => clearTimeout(timer);
  }, [expiry, qc]);

  return query;
}
