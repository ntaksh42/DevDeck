import { expect, it, vi } from "vitest";
import type { DiffLine } from "./diffModel";
import { splitCursorKeys } from "./splitCursor";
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

function keys(cursor: number, side: DiffSide = "right") {
  const setSide = vi.fn();
  const moveCursor = vi.fn();
  const result = splitCursorKeys({ split: true, lines, cursor, side, setSide, moveCursor });
  return { up: () => result.lineStep!(-1), down: () => result.lineStep!(1), to: result.setSide!, setSide, moveCursor };
}

it("moves to the other half of a changed row with left and right", () => {
  const a = keys(1);
  a.to("right");
  expect(a.moveCursor).toHaveBeenCalledWith(3);
  const b = keys(3);
  b.to("left");
  expect(b.moveCursor).toHaveBeenCalledWith(1);
});

it("only picks the side where the row has no other line", () => {
  for (const [cursor, to] of [[0, "left"], [5, "left"], [1, "left"]] as const) {
    const a = keys(cursor);
    a.to(to);
    expect(a.setSide).toHaveBeenCalledWith(to);
    expect(a.moveCursor).not.toHaveBeenCalled();
  }
});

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
  expect(b.setSide).not.toHaveBeenCalled();
});

it("stays at the ends and leaves the unified view alone", () => {
  expect(keys(0).up()).toBe(0);
  expect(keys(6).down()).toBe(6);
  expect(splitCursorKeys({ split: false, lines, cursor: 1, side: "right", setSide: vi.fn(), moveCursor: vi.fn() })).toEqual({});
});
