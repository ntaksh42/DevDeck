import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { rowsMoved, useHoldRows } from "./useHoldRows";

const list = (from: number, to: number) => Array.from({ length: to - from }, (_, index) => String(from + index));

it("tells how far the rows in view moved together", () => {
  expect(rowsMoved(list(0, 50), ["a", "b", ...list(0, 50)], 10, 10)).toBe(2);
  expect(rowsMoved(list(0, 50), list(3, 50), 10, 10)).toBe(-3);
  expect(rowsMoved(list(0, 50), [...list(0, 12), ...list(13, 50)], 10, 10)).toBe(0);
  // The first row in view alone goes elsewhere.
  expect(rowsMoved(list(0, 50), ["10", ...list(0, 10), ...list(11, 50)], 10, 10)).toBe(0);
  expect(rowsMoved(list(0, 50), list(0, 50).reverse(), 10, 10)).toBe(0);
  expect(rowsMoved(list(0, 50), list(60, 90), 10, 10)).toBe(0);
});

function hold(top: number) {
  const scroller = document.createElement("div");
  Object.defineProperties(scroller, { clientHeight: { value: 300 }, scrollHeight: { value: 3000 } });
  scroller.scrollTop = top;
  const { rerender } = renderHook(
    ({ rows, viewKey }) => useHoldRows(scroller, { rows, keyOf: (row) => row, rowHeight: 30, viewKey }),
    { initialProps: { rows: list(0, 100), viewKey: "date" } },
  );
  return { scroller, rerender };
}

it("keeps the rows being read in place when rows arrive above them", () => {
  const { scroller, rerender } = hold(310);
  rerender({ rows: ["new", "newer", ...list(0, 100)], viewKey: "date" });
  expect(scroller.scrollTop).toBe(370);
});

it("shows new rows at the top, and leaves the place alone when the reader sorts", () => {
  const atTop = hold(10);
  atTop.rerender({ rows: ["new", ...list(0, 100)], viewKey: "date" });
  expect(atTop.scroller.scrollTop).toBe(10);
  const sorted = hold(310);
  sorted.rerender({ rows: ["new", ...list(0, 100)], viewKey: "title" });
  expect(sorted.scroller.scrollTop).toBe(310);
});
