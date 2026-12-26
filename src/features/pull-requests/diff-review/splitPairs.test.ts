import { expect, it } from "vitest";
import { buildDiffLines } from "./diffModel";
import { lineOnSide } from "./splitPairs";

it("finds the line across the split view", () => {
  const lines = buildDiffLines("a\nold one\nb", "a\nnew one\nb");
  expect(lines.map((line) => line.kind)).toEqual(["context", "del", "add", "context"]);
  expect(lineOnSide(lines, 1, "right")).toBe(2);
  expect(lineOnSide(lines, 2, "left")).toBe(1);
  expect(lineOnSide(lines, 1, "left")).toBe(1);
  expect(lineOnSide(lines, 0, "right")).toBe(0);
  expect(lineOnSide(lines, -1, "right")).toBe(-1);
});

it("takes the nearest row when the cell across is empty, and stays when the change is on one half", () => {
  const uneven = buildDiffLines("a\none\ntwo\nthree\nb", "a\nzzz\nb");
  const added = uneven.findIndex((line) => line.kind === "add");
  expect([1, 2, 3].map((index) => lineOnSide(uneven, index, "right"))).toEqual([added, added, added]);
  const onlyAdded = buildDiffLines("a\nb", "a\nnew\nb");
  expect(lineOnSide(onlyAdded, 1, "left")).toBe(1);
});
