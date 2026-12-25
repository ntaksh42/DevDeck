import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useGridColumns } from "@/lib/useGridColumns";

afterEach(() => localStorage.clear());

describe("useGridColumns", () => {
  it("keeps shownColumns stable across re-renders so memoized rows skip them", () => {
    const visibleColumns = ["id", "title", "state"] as const;
    const { result, rerender } = renderHook(() =>
      useGridColumns({
        keys: ["id", "title", "state"],
        visibleColumns: [...visibleColumns],
        flexibleKey: "title",
        defaults: [60, 300, 90],
        min: [40, 120, 60],
        max: [120, 900, 200],
        storageKey: "test:grid-columns",
      }),
    );
    const first = result.current.shownColumns;
    rerender();
    rerender();
    expect(result.current.shownColumns).toBe(first);
    expect(first).toEqual(["id", "title", "state"]);
  });

  it("still renders when the browser storage is full", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    try {
      const { result } = renderHook(() =>
        useGridColumns({
          keys: ["id"], visibleColumns: ["id"], flexibleKey: "id",
          defaults: [60], min: [40], max: [120], storageKey: "test:full",
        }),
      );
      expect(result.current.widths).toEqual([60]);
    } finally {
      setItem.mockRestore();
    }
  });
});
