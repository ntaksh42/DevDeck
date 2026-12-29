import type { MouseEvent } from "react";
import { flushSync } from "react-dom";
import { activeLineText, clampCaretOffset, type CaretAnchor, type useDiffCaret } from "./diffCaret";
import { homeOffset, nextCaretLine, stepCaret, type CaretUnit } from "./caretMoves";
import type { DiffLine } from "./diffModel";
import type { CodeTextSelection } from "./diffTextSelection";
import { halfOf } from "./splitPairs";
import type { DiffSide } from "./threadPlacement";

export type CaretPlace = {
  col: number;
  /** The other end of the selection; null without one. */
  anchor: CaretAnchor | null;
  /** The column ↑ / ↓ aim for, when the line is too short for it. */
  goal?: number;
};

type Held = { anchor: CaretAnchor; head: CaretAnchor };

const ordered = ({ anchor, head }: Held): [CaretAnchor, CaretAnchor] =>
  anchor.line < head.line || (anchor.line === head.line && anchor.col <= head.col) ? [anchor, head] : [head, anchor];

/** Whether the selection made with the mouse was drawn from its end to its start. */
function drawnBackward(): boolean {
  const sel = window.getSelection();
  if (!sel?.anchorNode || !sel.focusNode) return false;
  if (sel.anchorNode === sel.focusNode) return sel.focusOffset < sel.anchorOffset;
  return !!(sel.anchorNode.compareDocumentPosition(sel.focusNode) & Node.DOCUMENT_POSITION_PRECEDING);
}

/** Puts the browser's own selection at a place in the code, for a Shift+click to go on from. */
function startSelectionAt(scope: HTMLElement, at: CaretAnchor, side: DiffSide | null) {
  const cell = [...scope.querySelectorAll(`[data-diff-code-line="${at.line}"]`)].find((found) =>
    !side || found.closest<HTMLElement>("[data-diff-side]")?.dataset.diffSide === side);
  if (!cell) return;
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
  let left = at.col;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent!.length;
    if (left <= length) return void window.getSelection()?.collapse(node, left);
    left -= length;
  }
  window.getSelection()?.collapse(cell, 0);
}

/** The keys that move the caret and select text, as they do in VS Code. */
export function useCaretMoves({ lines, cursor, split, side, setSide, caret, textSelection, selectedRows, moveTo, extendRows }: {
  lines: DiffLine[];
  cursor: number | null;
  split: boolean;
  side: DiffSide;
  setSide: (side: DiffSide) => void;
  caret: ReturnType<typeof useDiffCaret>;
  /** Text selected with the mouse. */
  textSelection: CodeTextSelection | null;
  /** The line a selection of whole lines (Shift+click on a row) starts at. */
  selectedRows: number | null;
  moveTo: (line: number, place: CaretPlace) => void;
  extendRows: (line: number) => void;
}) {
  const at: CaretAnchor | null = cursor == null || caret.caretCol == null ? null : { line: cursor, col: caret.caretCol };
  const held = (): Held | null => {
    if (at && caret.selection && caret.anchor) return { anchor: caret.anchor, head: at };
    if (!textSelection) return null;
    const start = { line: textSelection.startIndex, col: textSelection.startOffset - 1 };
    const end = { line: textSelection.endIndex, col: textSelection.endOffset - 1 };
    return drawnBackward() ? { anchor: end, head: start } : { anchor: start, head: end };
  };
  const go = (to: CaretAnchor, extend: boolean, goal?: number) => {
    const selected = held();
    const rows: CaretAnchor | null = selectedRows == null ? null : { line: selectedRows, col: 0 };
    const anchor = extend ? selected?.anchor ?? caret.anchor ?? rows ?? at : null;
    // The caret draws the selection from here on.
    if (textSelection) window.getSelection()?.removeAllRanges();
    if (split && at) {
      const half = halfOf(lines[at.line], side);
      if (half !== side) setSide(half);
    }
    moveTo(to.line, { col: to.col, anchor, goal });
  };
  const textAt = (line: number) => activeLineText(lines[line], split, split && cursor != null ? halfOf(lines[cursor], side) : side);

  return {
    moveCaret(direction: 1 | -1, extend = false, unit: CaretUnit = "char") {
      if (!at) return;
      const selected = held();
      if (selected && !extend && unit === "char") return go(ordered(selected)[direction === 1 ? 1 : 0], false);
      go(stepCaret(lines, selected?.head ?? at, direction, unit, split, side), extend);
    },
    moveCaretEdge(edge: "start" | "end", extend = false) {
      if (!at) return;
      const from = held()?.head ?? at;
      const text = textAt(from.line);
      go({ line: from.line, col: edge === "start" ? homeOffset(text, from.col) : text.length }, extend);
    },
    /** Shift+↑ / ↓: one line further, in the same column. Whole lines stay whole lines. */
    extendSelection(direction: 1 | -1) {
      if (!at) return;
      const selected = held();
      if (selectedRows != null && !selected && !caret.anchor) return extendRows(at.line + direction);
      const from = selected?.head ?? at;
      const line = nextCaretLine(lines, from.line, direction, split, side);
      if (line == null) return go({ line: from.line, col: direction === 1 ? textAt(from.line).length : 0 }, true);
      const goal = textSelection ? from.col : caret.goalCol();
      go({ line, col: clampCaretOffset(textAt(line), goal) }, true, goal);
    },
    /** Shift+Page Down / Page Up: as far as the page went. */
    extendToLine(line: number) {
      if (!at || !lines[line]) return;
      const half = split ? halfOf(lines[at.line], side) : side;
      const target = split && halfOf(lines[line], half) !== half ? nextCaretLine(lines, line, line < at.line ? -1 : 1, true, half) ?? at.line : line;
      const goal = textSelection ? held()!.head.col : caret.goalCol();
      go({ line: target, col: clampCaretOffset(textAt(target), goal) }, true, goal);
    },
    /** Ctrl+Shift+Home / End: to the start or end of the file. */
    extendToFileEdge(edge: "start" | "end") {
      if (!at) return;
      const line = nextCaretLine(lines, edge === "start" ? -1 : lines.length, edge === "start" ? 1 : -1, split, split ? halfOf(lines[at.line], side) : side);
      if (line != null) go({ line, col: edge === "start" ? 0 : textAt(line).length }, true);
    },
    /** Shift+click in the code selects from the caret, wherever the keyboard has taken it. */
    beforeShiftClick(event: MouseEvent<HTMLElement>, scope: HTMLElement | null) {
      const target = event.target as Element;
      if (!event.shiftKey || !at || textSelection || !scope?.contains(target) || !target.closest("[data-diff-code-line]")) return;
      const half = split ? halfOf(lines[at.line], side) : null;
      // Drawing the picked line replaces the text the selection would start in.
      flushSync(() => {});
      startSelectionAt(scope, caret.anchor ?? at, half);
    },
    /** The line ↑ / ↓ start from: with a selection its start or end, not the end the caret is at. */
    lineFrom(direction: 1 | -1): number | null {
      const selected = held();
      return selected ? ordered(selected)[direction === 1 ? 1 : 0].line : cursor;
    },
  };
}
