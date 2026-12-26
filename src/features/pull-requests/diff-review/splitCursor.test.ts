import { expect, it, vi } from "vitest";
import type { DiffLine } from "./diffModel";
import { splitLineStep } from "./splitCursor";
import type { DiffSide } from "./threadPlacement";

const line = (kind: DiffLine["kind"], text: string, baseLine: number | null, targetLine: number | null): DiffLine =>
  ({ kind, text, baseLine, targetLine });
// Rows on screen: [0|0], [1|3], [2|4], [ |5], [6|6]
const lines = [
  line("context", "start", 1, 1),
  line("del", "const alpha = 1;", 2, null),
  line("del", "const beta = 2;", 3, null),
  line("add", "const alpha = 10;", null, 2),
  line("add", "const beta = 20;", null, 3),
  line("add", "extra();", null, 4),
  line("context", "end", 4, 5),
];

function keys(cursor: number | null, side: DiffSide = "right") {
  const setSide = vi.fn();
  const step = (direction: 1 | -1) => splitLineStep({ lines, cursor, side, setSide }, direction);
  return { up: () => step(-1), down: () => step(1), setSide };
}

it("steps row by row on the half the cursor is on", () => {
  expect(keys(1).down()).toBe(2);
  expect(keys(3).down()).toBe(4);
  expect(keys(4).up()).toBe(3);
  expect(keys(0).down()).toBe(3);
  expect(keys(0, "left").down()).toBe(1);
});

it("takes the other line where the half is empty and keeps the side", () => {
  const a = keys(2, "right");
  expect(a.down()).toBe(5);
  expect(a.setSide).toHaveBeenCalledWith("left");
  const b = keys(5, "left");
  expect(b.down()).toBe(6);
  expect(b.setSide).not.toHaveBeenCalledWith("right");
});

it("returns to the same half after a row that has only the other one", () => {
  // Rows on screen: [0|0], [ |2], [1|3], [4|4]
  const added = [
    line("context", "start", 1, 1),
    line("del", "const alpha = 1;", 2, null),
    line("add", "import extra;", null, 2),
    line("add", "const alpha = 10;", null, 3),
    line("context", "end", 3, 4),
  ];
  const step = (cursor: number, direction: 1 | -1) => splitLineStep({ lines: added, cursor, side: "left", setSide: vi.fn() }, direction);
  expect(step(0, 1)).toBe(2);
  expect(step(2, 1)).toBe(1);
  expect(step(1, -1)).toBe(2);
});

it("stays at the ends and needs a cursor", () => {
  expect(keys(0).up()).toBe(0);
  expect(keys(6).down()).toBe(6);
  expect(keys(null).down()).toBeUndefined();
});
