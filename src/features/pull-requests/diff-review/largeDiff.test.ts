import { expect, it } from "vitest";
import { buildDiffLines, buildSegments, intralineChanges, detectMoves, indentGuides, type DiffLine } from "./diffModel";

const added: DiffLine = { kind: "add", baseLine: null, targetLine: 1, text: "repeated text" };
const context: DiffLine = { kind: "context", baseLine: 1, targetLine: 1, text: "" };

it("joins a short context gap to a very large run without overflowing the call stack", () => {
  const lines = [added, context, ...Array<DiffLine>(160_000).fill(added)];
  const segments = buildSegments(lines, { context: 0 });
  expect(segments).toHaveLength(1);
  expect(segments[0].rows.length).toBe(lines.length);
});

it("keeps repeated content out of move matches", () => {
  const removed: DiffLine = { ...added, kind: "del", targetLine: null, baseLine: 1 };
  expect(detectMoves([removed, context, ...Array<DiffLine>(40_000).fill(added)]).size).toBe(0);
});

it("uses the shallower indentation across a long blank run", () => {
  const deep = { ...added, text: "        deep" };
  const shallow = { ...added, text: "    shallow" };
  const { levels } = indentGuides([deep, ...Array<DiffLine>(50_000).fill(context), shallow, context]);
  expect(levels[1]).toBe(1);
  expect(levels[50_000]).toBe(1);
  expect(levels[levels.length - 1]).toBe(0);
});

it("keeps complete rewritten lines when the word comparison reaches its limit", () => {
  const before = "before ".repeat(3000);
  const after = "after ".repeat(3000);
  const lines = buildDiffLines(before, after);
  expect(intralineChanges(lines).size).toBe(0);
  expect(lines.map(line => line.text)).toEqual([before, after]);
});
