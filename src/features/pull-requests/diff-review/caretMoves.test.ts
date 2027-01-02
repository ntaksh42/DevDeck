import { expect, it } from "vitest";
import { homeOffset, nextCaretLine, stepCaret, withoutEmptyEnd, wordOffset } from "./caretMoves";
import type { DiffLine } from "./diffModel";

const line = (kind: DiffLine["kind"], text: string, baseText?: string): DiffLine =>
  ({ kind, text, baseLine: kind === "add" ? null : 1, targetLine: kind === "del" ? null : 1, ...(baseText ? { baseText } : {}) });

/** Every stop from one end of the text to the other. */
function stops(text: string, direction: 1 | -1) {
  const found: number[] = [];
  let at = direction === 1 ? 0 : text.length;
  while (at !== (direction === 1 ? text.length : 0)) found.push(at = wordOffset(text, at, direction));
  return found;
}

it("moves by word as VS Code does: to the ends going right, to the starts going left", () => {
  const text = "  const user = api.get(id);";
  expect(stops(text, 1).map((at) => text.slice(0, at))).toEqual([
    "  const", "  const user", "  const user =", "  const user = api", "  const user = api.get", "  const user = api.get(id", text,
  ]);
  expect(stops(text, -1).map((at) => text.slice(at))).toEqual([
    ");", "id);", "get(id);", "api.get(id);", "= api.get(id);", "user = api.get(id);", "const user = api.get(id);", text,
  ]);
  expect(wordOffset("foo   ", 3, 1)).toBe(6);
  expect(wordOffset("", 0, 1)).toBe(0);
  // VS Code WordStartFast skips a single separator touching the word before it, not the one after it.
  expect(wordOffset("if (foo)", 4, -1)).toBe(3);
  expect(wordOffset("foo( bar)", 4, -1)).toBe(0);
  // Starting inside a multi-char separator skips the single remaining separator touching the next/prev word.
  expect(wordOffset("foo..bar", 4, 1)).toBe(8);
  expect(wordOffset("foo..bar", 4, -1)).toBe(0);
  expect(wordOffset("foo...bar", 4, 1)).toBe(6);
  expect(wordOffset("foo...bar", 4, -1)).toBe(0);
});

it("stops between the words of Japanese text", () => {
  const text = "// 在庫を確認する。";
  const found = stops(text, 1);
  expect(found.length).toBeGreaterThan(3);
  expect(found).toContain("// 在庫".length);
});

it("goes to the first character of the line and then to its start", () => {
  expect(homeOffset("    foo", 6)).toBe(4);
  expect(homeOffset("    foo", 4)).toBe(0);
  expect(homeOffset("    foo", 0)).toBe(4);
  expect(homeOffset("   ", 2)).toBe(0);
});

it("goes on into the next line, in the split view the next one of the same half", () => {
  const lines = [line("context", "ab"), line("del", "old"), line("add", "new word"), line("context", "end", "was")];
  expect(stepCaret(lines, { line: 0, col: 2 }, 1, "char", false, "right")).toEqual({ line: 1, col: 0 });
  expect(stepCaret(lines, { line: 0, col: 2 }, 1, "char", true, "right")).toEqual({ line: 2, col: 0 });
  expect(stepCaret(lines, { line: 0, col: 2 }, 1, "word", true, "right")).toEqual({ line: 2, col: 3 });
  expect(stepCaret(lines, { line: 3, col: 0 }, -1, "char", true, "left")).toEqual({ line: 1, col: 3 });
  expect(stepCaret(lines, { line: 0, col: 0 }, -1, "char", false, "right")).toEqual({ line: 0, col: 0 });
  expect(stepCaret(lines, { line: 3, col: 3 }, 1, "word", false, "right")).toEqual({ line: 3, col: 3 });
  expect(nextCaretLine(lines, 2, -1, true, "right")).toBe(0);
});

it("leaves out a last line of which nothing is selected", () => {
  const lines = [line("context", "ab"), line("del", "old"), line("add", "new")];
  const selection = { startIndex: 0, endIndex: 2, startOffset: 1, endOffset: 1 };
  expect(withoutEmptyEnd(lines, selection, true)).toEqual({ ...selection, endIndex: 0, endOffset: 3 });
  expect(withoutEmptyEnd(lines, selection, false)).toEqual({ ...selection, endIndex: 1, endOffset: 4 });
  expect(withoutEmptyEnd(lines, { ...selection, endOffset: 2 }, false)).toMatchObject({ endIndex: 2 });
  expect(withoutEmptyEnd(lines, null, false)).toBeNull();
});
