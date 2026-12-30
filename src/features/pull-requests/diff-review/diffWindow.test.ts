import { expect, it } from "vitest";
import { computeRowWindow, ESTIMATED_ROW_HEIGHT, RowHeights } from "./diffWindow";

it("draws the opening viewport and a small buffer in a 20,000-row diff", () => {
  const rows = new RowHeights(20_000);
  const viewportHeight = 640;
  const win = computeRowWindow(20_000, 0, viewportHeight, null, rows);
  expect(win.start).toBe(0);
  expect(rows.top(win.end)).toBeGreaterThan(viewportHeight);
  expect(win.end).toBeLessThan(100);
});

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
  expect(win.bottomPadding).toBe((1000 - win.end) * ESTIMATED_ROW_HEIGHT + 120 - ESTIMATED_ROW_HEIGHT);
});

it("maps every boundary after overlapping measurements in an uneven file", () => {
  const heights = Array<number>(1031).fill(ESTIMATED_ROW_HEIGHT);
  const rows = new RowHeights(heights.length);
  for (let i = 0; i < 50; i++) {
    const start = (i * 137) % 980;
    const sizes = Array.from({ length: 51 }, (_, j) => 11 + ((i + j) % 30) * 1.25);
    heights.splice(start, sizes.length, ...sizes);
    rows.measure(start, sizes);
  }
  let top = 0;
  heights.forEach((height, index) => {
    expect(rows.top(index)).toBe(top);
    expect(rows.rowAt(top)).toBe(index);
    top += height;
    expect(rows.rowAt(top - 0.25)).toBe(index);
  });
  expect(rows.top(heights.length)).toBe(top);
});

it("uses a custom estimated row height for unseen rows above 400 lines", () => {
  const rows = new RowHeights(600, 24);
  const win = computeRowWindow(600, 24 * 350, 480, null, rows);
  expect(win.topPadding).toBe(win.start * 24);
  expect(win.bottomPadding).toBe((600 - win.end) * 24);
  expect(rows.rowAt(24 * 450)).toBe(450);
});
