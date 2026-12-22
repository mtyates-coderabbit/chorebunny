import { act, renderHook } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { useSelectedChild } from "@/hooks/useSelectedChild";
import type { Child } from "@/lib/types";

const KEY = "chorebunny:selectedChildId";
const ALICE: Child = { id: 1, name: "Alice", avatar: "🐰", color: "#F97316", created_at: "" };
const BOB: Child = { id: 2, name: "Bob", avatar: "🐻", color: "#7DD3FC", created_at: "" };

describe("useSelectedChild", () => {
  it("resolves to null until children have loaded, even with a stored id", () => {
    localStorage.setItem(KEY, "1");
    const { result } = renderHook(() => useSelectedChild(undefined));
    expect(result.current[0]).toBeNull();
    expect(localStorage.getItem(KEY)).toBe("1");
  });

  it("auto-selects the only child without persisting it", () => {
    const { result } = renderHook(() => useSelectedChild([ALICE]));
    expect(result.current[0]).toBe(1);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("does not auto-select when there are several children and none is stored", () => {
    const { result } = renderHook(() => useSelectedChild([ALICE, BOB]));
    expect(result.current[0]).toBeNull();
  });

  it("persists a selection so a later mount (reload or another page) restores it", () => {
    const first = renderHook(() => useSelectedChild([ALICE, BOB]));
    act(() => first.result.current[1](2));
    expect(first.result.current[0]).toBe(2);
    expect(localStorage.getItem(KEY)).toBe("2");
    first.unmount();

    const second = renderHook(() => useSelectedChild([ALICE, BOB]));
    expect(second.result.current[0]).toBe(2);
  });

  it("keeps simultaneously mounted pickers in sync", () => {
    const a = renderHook(() => useSelectedChild([ALICE, BOB]));
    const b = renderHook(() => useSelectedChild([ALICE, BOB]));
    act(() => a.result.current[1](1));
    expect(b.result.current[0]).toBe(1);
  });

  it("follows a selection made in another tab", () => {
    const { result } = renderHook(() => useSelectedChild([ALICE, BOB]));
    act(() => {
      localStorage.setItem(KEY, "2");
      window.dispatchEvent(new StorageEvent("storage", { key: KEY }));
    });
    expect(result.current[0]).toBe(2);
  });

  it("clears a stored child that no longer exists and asks for a new choice", () => {
    localStorage.setItem(KEY, "99");
    const { result } = renderHook(() => useSelectedChild([ALICE, BOB]));
    expect(result.current[0]).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("falls back to the only remaining child after the stored one is deleted", () => {
    localStorage.setItem(KEY, "2");
    const { result, rerender } = renderHook(({ kids }) => useSelectedChild(kids), {
      initialProps: { kids: [ALICE, BOB] },
    });
    expect(result.current[0]).toBe(2);
    rerender({ kids: [ALICE] });
    expect(result.current[0]).toBe(1);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("ignores a malformed stored value", () => {
    localStorage.setItem(KEY, "not-a-number");
    const { result } = renderHook(() => useSelectedChild([ALICE, BOB]));
    expect(result.current[0]).toBeNull();
  });
});
