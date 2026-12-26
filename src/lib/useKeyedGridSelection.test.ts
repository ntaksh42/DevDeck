import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useKeyedGridSelection } from "./useKeyedGridSelection";

it("moves near the end without scanning the list and follows the key after refresh", () => {
  const rows = Array.from({ length: 10000 }, (_, i) => String(i));
  const keyOf = vi.fn((row: string) => row);
  const { result, rerender } = renderHook((items) => useKeyedGridSelection(items, keyOf), { initialProps: rows });
  keyOf.mockClear();
  act(() => result.current.setSelectedIndex(9998));
  expect(result.current.selectedRow).toBe("9998");
  expect(keyOf.mock.calls.length).toBeLessThan(10);
  rerender(["9998", "10"]);
  expect(result.current.selectedIndex).toBe(0);
  rerender(["10"]);
  expect(result.current.selectedRow).toBe("10");
});

it("moves to the next visible row when the selected group collapses", () => {
  const rows = ["a", "b", "c", "d"];
  const { result, rerender } = renderHook(
    (visible) => useKeyedGridSelection(rows, (row) => row, visible),
    { initialProps: [0, 1, 2, 3] },
  );
  act(() => result.current.setSelectedIndex(1));
  rerender([0, 3]);
  expect(result.current.selectedRow).toBe("d");
  expect(result.current.visiblePositions?.get(3)).toBe(1);
  rerender([]);
  expect(result.current.selectedIndex).toBe(-1);
  expect(result.current.selectedRow).toBeNull();
});
