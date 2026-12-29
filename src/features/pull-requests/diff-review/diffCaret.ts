import { useCallback, useMemo, useRef, useState } from "react";
import { oldText, type DiffLine } from "./diffModel";
import { codeCaret, type CodeTextSelection } from "./diffTextSelection";
import { zoomOf } from "./diffWindow";
import { lineCommentSide, type DiffSide } from "./threadPlacement";

export type CaretAnchor = { line: number; col: number };

/** Text of `line` shown on the active side of the diff. */
export function activeLineText(line: DiffLine | undefined, split: boolean, side: DiffSide): string {
  if (!line) return "";
  if (split && line.kind === "context" && side === "left") return oldText(line);
  return line.text;
}

/** Clamps a 0-based UTF-16 offset to `text` without splitting a surrogate pair. */
export function clampCaretOffset(text: string, offset: number): number {
  if (offset <= 0 || text.length === 0) return 0;
  if (offset >= text.length) return text.length;
  const code = text.charCodeAt(offset);
  const prev = text.charCodeAt(offset - 1);
  if (code >= 0xdc00 && code <= 0xdfff && prev >= 0xd800 && prev <= 0xdbff) return offset - 1;
  return offset;
}

/** Moves a 0-based offset one character left or right, stopping at line ends. */
export function stepCaretOffset(text: string, offset: number, direction: 1 | -1): number {
  const at = clampCaretOffset(text, offset);
  if (direction === 1) {
    if (at >= text.length) return text.length;
    const cp = text.codePointAt(at);
    return Math.min(text.length, at + (cp != null && cp > 0xffff ? 2 : 1));
  }
  if (at <= 0) return 0;
  const prev = text.charCodeAt(at - 1);
  const before = at >= 2 ? text.charCodeAt(at - 2) : 0;
  const step = prev >= 0xdc00 && prev <= 0xdfff && before >= 0xd800 && before <= 0xdbff ? 2 : 1;
  return Math.max(0, at - step);
}

/** Normalizes start/end indices so `startIndex <= endIndex`. */
export function normalizeSelectionRange<T extends { startIndex: number; endIndex: number; startOffset?: number; endOffset?: number }>(range: T): T {
  if (range.startIndex <= range.endIndex) return range;
  return {
    ...range,
    startIndex: range.endIndex,
    endIndex: range.startIndex,
    startOffset: range.endOffset,
    endOffset: range.startOffset,
  };
}

/** 0-based column ranges on line `index` for a keyboard or composer selection. */
export function lineSelectionRanges(
  lines: DiffLine[],
  selection: { startIndex: number; endIndex: number; startOffset?: number; endOffset?: number; side?: DiffSide } | null | undefined,
  index: number,
  split: boolean,
  mirror: boolean,
  fallbackSide: DiffSide = "right",
): [number, number][] {
  if (!selection || selection.startOffset == null || selection.endOffset == null) return [];
  const norm = normalizeSelectionRange({
    ...selection,
    startOffset: selection.startOffset,
    endOffset: selection.endOffset,
  });
  const { startIndex, endIndex, startOffset, endOffset } = norm;
  if (index < startIndex || index > endIndex) return [];
  const side = lineCommentSide(lines.slice(startIndex, endIndex + 1), selection.side ?? fallbackSide);
  const left = side === "left";
  const kind = lines[index]?.kind;
  if (!kind || kind === (left ? "add" : "del")) return [];
  if (split && kind === "context" && mirror === left) return [];
  const all = (split && !mirror ? oldText(lines[index]) : lines[index].text).length;
  if ([startIndex, endIndex].some((end) => lines[end]?.kind === (left ? "add" : "del"))) {
    return all > 0 ? [[0, all]] : [];
  }
  const from = index === startIndex ? startOffset - 1 : 0;
  const to = index === endIndex ? endOffset - 1 : all;
  return to > from ? [[from, to]] : [];
}

/** The columns selected on line `index` of the one-column view, where a selection runs over removed and added lines alike. */
export function plainSelectionRanges(lines: DiffLine[], selection: CodeTextSelection, index: number): [number, number][] {
  if (index < selection.startIndex || index > selection.endIndex) return [];
  const from = index === selection.startIndex ? selection.startOffset - 1 : 0;
  const to = index === selection.endIndex ? selection.endOffset - 1 : lines[index].text.length;
  return to > from ? [[from, to]] : [];
}

/** Extracts plain text for a line-and-column selection. */
export function readSelectionText(lines: DiffLine[], selection: CodeTextSelection, split: boolean): string {
  const norm = normalizeSelectionRange(selection);
  const onLeft = lineCommentSide(lines.slice(norm.startIndex, norm.endIndex + 1), selection.side ?? "right") === "left";
  // One column shows both files: what is copied is what is marked.
  const skip = !split ? null : onLeft ? "add" : "del";
  const parts: string[] = [];
  for (let i = norm.startIndex; i <= norm.endIndex; i += 1) {
    const line = lines[i];
    if (!line || line.kind === skip) continue;
    const text = split && onLeft ? oldText(line) : line.text;
    const from = i === norm.startIndex ? norm.startOffset - 1 : 0;
    const to = i === norm.endIndex ? norm.endOffset - 1 : text.length;
    parts.push(text.slice(Math.max(0, from), Math.min(text.length, to)));
  }
  return parts.join("\n");
}

/** Scrolls an unwrapped unified diff pane horizontally so `[data-diff-caret]` stays in view. */
export function revealCaretHorizontally(root: HTMLElement | null, atStart: boolean): void {
  const caret = root?.querySelector<HTMLElement>('[data-diff-caret="true"]');
  const scroller = caret?.closest<HTMLElement>("[data-diff-scroll], .overflow-x-auto");
  if (!caret || !scroller || scroller.scrollWidth <= scroller.clientWidth) return;
  if (atStart) {
    scroller.scrollLeft = 0;
    return;
  }
  const rect = caret.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  if (view.width <= 0) return;
  const pad = 24;
  if (rect.left < view.left + 2 && scroller.scrollLeft > 0) {
    scroller.scrollLeft = Math.max(0, scroller.scrollLeft - (view.left - rect.left + pad) / zoomOf(scroller));
  } else if (rect.right > view.right - 2) {
    scroller.scrollLeft += (rect.right - view.right + pad) / zoomOf(scroller);
  }
}

/** Tracks the column caret and Shift-selection anchor on the active diff line. */
export function useDiffCaret(lines: DiffLine[], cursor: number | null, split: boolean, side: DiffSide) {
  const [col, setCol] = useState(0);
  const [anchor, setAnchor] = useState<CaretAnchor | null>(null);
  const [moveSeq, setMoveSeq] = useState(0);
  const preferredRef = useRef<number | null>(null);
  const pickedLineRef = useRef<number | null>(null);
  const text = activeLineText(cursor == null ? undefined : lines[cursor], split, side);
  const caretCol = cursor == null ? null : clampCaretOffset(text, col);

  const selection = useMemo<CodeTextSelection | null>(() => {
    if (cursor == null || anchor == null || caretCol == null) return null;
    const anchorText = activeLineText(lines[anchor.line], split, side);
    const aCol = clampCaretOffset(anchorText, anchor.col);
    if (anchor.line === cursor && aCol === caretCol) return null;
    const forward = anchor.line < cursor || (anchor.line === cursor && aCol <= caretCol);
    const [startIndex, startCol, endIndex, endCol] = forward
      ? [anchor.line, aCol, cursor, caretCol]
      : [cursor, caretCol, anchor.line, aCol];
    const selSide = lineCommentSide(lines.slice(startIndex, endIndex + 1), split ? side : "right");
    return {
      startIndex,
      endIndex,
      startOffset: startCol + 1,
      endOffset: endCol + 1,
      ...(selSide === "left" ? { side: "left" as const } : {}),
    };
  }, [cursor, anchor, caretCol, lines, split, side]);

  /** Puts the caret in the line the cursor is on, or moves to with this. */
  const place = useCallback((nextCol: number, nextAnchor: CaretAnchor | null, goal = nextCol) => {
    setAnchor(nextAnchor);
    preferredRef.current = goal;
    setCol(nextCol);
    setMoveSeq((n) => n + 1);
  }, []);
  const goalCol = useCallback(() => preferredRef.current ?? clampCaretOffset(text, col), [text, col]);

  const setAt = useCallback((offset: number) => {
    setAnchor(null);
    preferredRef.current = offset;
    setCol(offset);
  }, []);

  const keepForLine = useCallback((nextLineIndex: number, nextSide: DiffSide = side, keepAnchor = false) => {
    if (!keepAnchor) setAnchor(null);
    const nextText = activeLineText(lines[nextLineIndex], split, nextSide);
    const goal = preferredRef.current ?? clampCaretOffset(text, col);
    preferredRef.current = goal;
    setCol(clampCaretOffset(nextText, goal));
    setMoveSeq((n) => n + 1);
  }, [lines, split, side, text, col]);

  const reset = useCallback(() => {
    setAnchor(null);
    preferredRef.current = null;
    setCol(0);
  }, []);

  const clearAnchor = useCallback(() => setAnchor(null), []);

  const markPicked = useCallback((index: number, currentCursor: number | null) => {
    pickedLineRef.current = index;
    setAnchor(null);
    if (index !== currentCursor) reset();
  }, [reset]);

  const syncFromClick = useCallback((scope: HTMLElement | null, hasSelection: boolean, currentCursor: number | null) => {
    if (!hasSelection) {
      const clicked = codeCaret(scope);
      if (clicked && (clicked.line === currentCursor || clicked.line === pickedLineRef.current)) setAt(clicked.offset);
    }
    pickedLineRef.current = null;
  }, [setAt]);

  return {
    caretCol,
    anchor,
    selection,
    moveSeq,
    place,
    goalCol,
    setAt,
    keepForLine,
    reset,
    clearAnchor,
    markPicked,
    syncFromClick,
  };
}
