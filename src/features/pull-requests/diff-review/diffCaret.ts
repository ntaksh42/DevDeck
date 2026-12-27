import { useCallback, useRef, useState } from "react";
import { oldText, type DiffLine } from "./diffModel";
import { codeCaret } from "./diffTextSelection";
import { zoomOf } from "./diffWindow";
import type { DiffSide } from "./threadPlacement";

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

/** Tracks the column caret on the active diff line and preserves goal column across vertical moves. */
export function useDiffCaret(lines: DiffLine[], cursor: number | null, split: boolean, side: DiffSide) {
  const [col, setCol] = useState(0);
  const [moveSeq, setMoveSeq] = useState(0);
  const preferredRef = useRef<number | null>(null);
  const pickedLineRef = useRef<number | null>(null);
  const text = activeLineText(cursor == null ? undefined : lines[cursor], split, side);
  const caretCol = cursor == null ? null : clampCaretOffset(text, col);

  const move = useCallback((direction: 1 | -1) => {
    if (cursor == null) return;
    const next = stepCaretOffset(text, clampCaretOffset(text, col), direction);
    preferredRef.current = next;
    setCol(next);
    setMoveSeq((n) => n + 1);
  }, [cursor, text, col]);

  const moveEdge = useCallback((edge: "start" | "end") => {
    if (cursor == null) return;
    const next = edge === "start" ? 0 : text.length;
    preferredRef.current = next;
    setCol(next);
    setMoveSeq((n) => n + 1);
  }, [cursor, text]);

  const setAt = useCallback((offset: number) => {
    preferredRef.current = offset;
    setCol(offset);
  }, []);

  const keepForLine = useCallback((nextLineIndex: number, nextSide: DiffSide = side) => {
    const nextText = activeLineText(lines[nextLineIndex], split, nextSide);
    const goal = preferredRef.current ?? clampCaretOffset(text, col);
    preferredRef.current = goal;
    setCol(clampCaretOffset(nextText, goal));
    setMoveSeq((n) => n + 1);
  }, [lines, split, side, text, col]);

  const reset = useCallback(() => {
    preferredRef.current = null;
    setCol(0);
  }, []);

  const markPicked = useCallback((index: number, currentCursor: number | null) => {
    pickedLineRef.current = index;
    if (index !== currentCursor) reset();
  }, [reset]);

  const syncFromClick = useCallback((scope: HTMLElement | null, hasSelection: boolean, currentCursor: number | null) => {
    if (!hasSelection) {
      const clicked = codeCaret(scope);
      if (clicked && (clicked.line === currentCursor || clicked.line === pickedLineRef.current)) setAt(clicked.offset);
    }
    pickedLineRef.current = null;
  }, [setAt]);

  return { caretCol, moveSeq, move, moveEdge, setAt, keepForLine, reset, markPicked, syncFromClick };
}
