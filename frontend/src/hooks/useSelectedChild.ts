import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { Child } from "@/lib/types";

const STORAGE_KEY = "chorebunny:selectedChildId";
const CHANGE_EVENT = "chorebunny:selected-child-change";

function readStoredId(): number | null {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  const id = raw === null ? NaN : Number(raw);
  return Number.isInteger(id) ? id : null;
}

function writeStoredId(id: number | null) {
  if (id === null) window.localStorage.removeItem(STORAGE_KEY);
  else window.localStorage.setItem(STORAGE_KEY, String(id));
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

/**
 * Return the selected child id shared across pages and reloads, plus a setter.
 * Resolves to null until children load; a stored id for a child that no longer
 * exists is cleared, and a household with exactly one child auto-selects it.
 */
export function useSelectedChild(children: Child[] | undefined): [number | null, (id: number) => void] {
  const storedId = useSyncExternalStore(subscribe, readStoredId, () => null);
  const storedExists = children?.some((c) => c.id === storedId) ?? false;

  useEffect(() => {
    if (children && storedId !== null && !storedExists) writeStoredId(null);
  }, [children, storedId, storedExists]);

  const select = useCallback((id: number) => writeStoredId(id), []);

  if (!children) return [null, select];
  if (storedExists) return [storedId, select];
  if (children.length === 1) return [children[0].id, select];
  return [null, select];
}
