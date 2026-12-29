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
    ({ rows, viewKey }) => useHoldRows(scroller, { list: "list", rows, keyOf: (row) => row, rowHeight: 30, viewKey }),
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

it("goes back to the rows that were in view when the list is shown again", () => {
  const visit = (rows: string[]) => {
    const scroller = document.createElement("div");
    Object.defineProperties(scroller, { clientHeight: { value: 300 }, scrollHeight: { value: 3000 } });
    const hook = renderHook((shown) => useHoldRows(scroller, { list: "kept", rows: shown, keyOf: (row) => row, rowHeight: 30, viewKey: "" }), { initialProps: rows });
    const scroll = (top: number) => { scroller.scrollTop = top; scroller.dispatchEvent(new Event("scroll")); };
    return { scroller, scroll, ...hook };
  };
  const first = visit(list(0, 100));
  first.scroll(310);
  first.unmount();
  // Left again before the rows arrived: nothing is forgotten.
  visit([]).unmount();
  const second = visit([]);
  second.rerender(["new", ...list(0, 100)]);
  expect(second.scroller.scrollTop).toBe(340);
  second.scroll(0);
  second.unmount();
  expect(visit(list(0, 100)).scroller.scrollTop).toBe(0);
});

it("updates lastTop after correcting scrollTop across consecutive updates", () => {
  const scroller = document.createElement("div");
  let scrollHeight = 3000;
  Object.defineProperties(scroller, {
    clientHeight: { value: 300 },
    scrollHeight: { get: () => scrollHeight },
  });
  scroller.scrollTop = 310;
  const { rerender } = renderHook(
    ({ rows }) => useHoldRows(scroller, { list: "consecutive", rows, keyOf: (row) => row, rowHeight: 30, viewKey: "date" }),
    { initialProps: { rows: list(0, 100) } },
  );
  // First sync prepends 2 rows without a scroll event firing afterwards.
  rerender({ rows: ["a", "b", ...list(0, 100)] });
  expect(scroller.scrollTop).toBe(370);
  // Second sync shrinks the list down to its end, clamping scrollTop.
  scrollHeight = 600;
  scroller.scrollTop = 300;
  rerender({ rows: ["x", "y", "a", "b", ...list(0, 16)] });
  // Base top must be the adjusted 370 (+2 rows = 430), not the stale 310 (+2 = 370).
  expect(scroller.scrollTop).toBe(430);
});
