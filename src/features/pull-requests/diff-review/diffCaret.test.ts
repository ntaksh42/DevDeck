import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import type { DiffLine } from "./diffModel";
import { activeLineText, clampCaretOffset, lineSelectionRanges, readSelectionText, stepCaretOffset, useDiffCaret } from "./diffCaret";

const line = (kind: DiffLine["kind"], text: string, baseText?: string): DiffLine =>
  ({ kind, text, baseLine: kind === "add" ? null : 1, targetLine: kind === "del" ? null : 1, ...(baseText ? { baseText } : {}) });

it("reads the active half text in split and unified modes", () => {
  const ctx = line("context", "  new", "old");
  expect(activeLineText(ctx, true, "left")).toBe("old");
  expect(activeLineText(ctx, true, "right")).toBe("  new");
  expect(activeLineText(ctx, false, "left")).toBe("  new");
  expect(activeLineText(line("del", "removed"), true, "right")).toBe("removed");
});

it("steps by character, stops at line edges and handles surrogate pairs", () => {
  const text = "a😀b";
  expect(stepCaretOffset(text, 0, -1)).toBe(0);
  expect(stepCaretOffset(text, 0, 1)).toBe(1);
  expect(stepCaretOffset(text, 1, 1)).toBe(3);
  expect(stepCaretOffset(text, 3, 1)).toBe(4);
  expect(stepCaretOffset(text, 4, 1)).toBe(4);
  expect(stepCaretOffset(text, 3, -1)).toBe(1);
  expect(clampCaretOffset(text, 2)).toBe(1);
});

it("tracks caret column, clamps across shorter lines and restores preferred column", () => {
  const lines = [
    line("context", "const longVariable = 1;"),
    line("context", "ok"),
    line("add", "return longVariable + 2;"),
  ];
  const { result, rerender } = renderHook(
    ({ cursor }: { cursor: number | null }) => useDiffCaret(lines, cursor, false, "right"),
    { initialProps: { cursor: 0 } },
  );
  expect(result.current.caretCol).toBe(0);
  act(() => result.current.moveEdge("end"));
  expect(result.current.caretCol).toBe(lines[0].text.length);
  act(() => result.current.move(-1));
  expect(result.current.caretCol).toBe(lines[0].text.length - 1);

  act(() => result.current.keepForLine(1));
  rerender({ cursor: 1 });
  expect(result.current.caretCol).toBe(2);

  act(() => result.current.keepForLine(2));
  rerender({ cursor: 2 });
  expect(result.current.caretCol).toBe(lines[0].text.length - 1);

  act(() => result.current.reset());
  expect(result.current.caretCol).toBe(0);
});

it("extends a character range with Shift, collapses when returned and extracts selected text", () => {
  const lines = [
    line("context", "const alpha = 1;"),
    line("add", "const beta = 2;"),
  ];
  const { result, rerender } = renderHook(
    ({ cursor }: { cursor: number | null }) => useDiffCaret(lines, cursor, true, "right"),
    { initialProps: { cursor: 0 } },
  );
  act(() => result.current.move(1));
  act(() => result.current.move(1));
  act(() => result.current.moveEdge("end", true));
  expect(result.current.selection).toEqual({
    startIndex: 0,
    endIndex: 0,
    startOffset: 3,
    endOffset: lines[0].text.length + 1,
  });
  expect(readSelectionText(lines, result.current.selection!, true)).toBe("nst alpha = 1;");
  expect(lineSelectionRanges(lines, result.current.selection, 0, true, true)).toEqual([[2, lines[0].text.length]]);
  expect(lineSelectionRanges(lines, result.current.selection, 0, true, false)).toEqual([]);

  act(() => result.current.keepForLine(1, "right", true));
  rerender({ cursor: 1 });
  expect(result.current.selection).toEqual({
    startIndex: 0,
    endIndex: 1,
    startOffset: 3,
    endOffset: lines[1].text.length + 1,
  });
  expect(readSelectionText(lines, result.current.selection!, true)).toBe("nst alpha = 1;\nconst beta = 2;");

  act(() => result.current.move(-1, false));
  expect(result.current.selection).toBeNull();
});
