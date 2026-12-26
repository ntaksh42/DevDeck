import { expect, it } from "vitest";
import { buildDiffLines, buildSegments, intralineChanges, type DiffLine } from "./diffModel";

const added: DiffLine = { kind: "add", baseLine: null, targetLine: 1, text: "repeated text" };
const context: DiffLine = { kind: "context", baseLine: 1, targetLine: 1, text: "" };

it("joins a short context gap to a very large run without overflowing the call stack", () => {
  const lines = [added, context, ...Array<DiffLine>(160_000).fill(added)];
  const segments = buildSegments(lines, { context: 0 });
  expect(segments).toHaveLength(1);
  expect(segments[0].rows.length).toBe(lines.length);
});

it("marks rewritten lines whole when the word comparison reaches its limit", () => {
  const before = "before ".repeat(3000);
  const after = "after ".repeat(3000);
  const lines = buildDiffLines(before, after);
  expect([...intralineChanges(lines).values()]).toEqual([[[0, before.length]], [[0, after.length]]]);
  expect(lines.map(line => line.text)).toEqual([before, after]);
});

it("compares later blocks in words once a file has used up its share of character comparisons", () => {
  const line = (kind: "add" | "del", text: string): DiffLine => ({ kind, baseLine: 1, targetLine: 1, text });
  const small = [line("del", "abcxyz12"), line("add", "defxyz12")];
  expect(intralineChanges(small).get(0)).toEqual([[0, 3]]);
  const rewritten = [line("del", "a".repeat(900)), line("add", "b".repeat(900)), context];
  expect(intralineChanges([...rewritten, ...small]).get(rewritten.length)).toEqual([[0, 8]]);
});

it("keeps comparing later blocks in words after a rewrite full of emoji", () => {
  const line = (kind: "add" | "del", text: string): DiffLine => ({ kind, baseLine: 1, targetLine: 1, text });
  const emoji = [line("del", "😀".repeat(300)), line("add", "😅".repeat(300)), context];
  const words = [line("del", "keep foo keep"), line("add", "keep bar keep"), context];
  const marks = intralineChanges([...emoji, ...words, ...words]);
  for (const at of [3, 4, 6, 7]) expect(marks.get(at)).toEqual([[5, 8]]);
});
