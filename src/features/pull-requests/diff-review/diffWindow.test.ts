import { expect, it } from "vitest";
import { computeRowWindow, RowHeights } from "./diffWindow";

it("keeps fractional wrapped heights and replaces the height when a thread closes", () => {
  const rows = new RowHeights(1000);
  rows.measure(10, [15.5, 240.25, 31.5]);
  rows.measure(700, [64]);
  expect(rows.rowAt(rows.top(11) + 240)).toBe(11);
  expect(rows.rowAt(rows.top(12))).toBe(12);
  const below = rows.top(701);
  rows.measure(11, [15.5]);
  expect(rows.top(701)).toBe(below - 224.75);
  expect(rows.top(701) - rows.top(700)).toBe(64);
  expect(rows.rowAt(rows.top(1000))).toBe(999);
});

it("uses measured offsets for both spacers and the first visible row", () => {
  const rows = new RowHeights(1000);
  rows.measure(0, Array(300).fill(64));
  rows.measure(900, [120]);
  const win = computeRowWindow(1000, rows.top(250), 600, null, rows);
  expect(win.start).toBeLessThan(250);
  expect(win.end).toBeGreaterThan(250);
  expect(win.topPadding).toBe(win.start * 64);
  expect(win.bottomPadding).toBe((1000 - win.end) * 16 + 104);
});
