import type { PrThread } from "@/lib/azdoCommands";
import { oldText, type DiffLine } from "./diffModel";

/** 1-based line-and-column text selection inside the diff code view. */
export type CodeTextSelection = {
  startIndex: number;
  endIndex: number;
  startOffset: number;
  endOffset: number;
  /** Set when the selection starts on the old (left) half of the split view. */
  side?: "left";
};

/** On a press in the diff: a drag from a half of the split view selects that half only (see syntax.css). */
export function keepSelectionOnSide(event: Pick<MouseEvent, "target" | "shiftKey"> & { currentTarget: HTMLElement }) {
  const pane = event.currentTarget;
  // Shift + click extends the selection there is.
  if (event.shiftKey && pane.dataset.selectSide) return;
  const side = (event.target as Element).closest<HTMLElement>("[data-diff-side]")?.dataset.diffSide;
  if (side) pane.dataset.selectSide = side;
  else delete pane.dataset.selectSide;
}

/**
 * Windows selects the space after a double-clicked word too; give it back.
 * A double-click on the spaces themselves keeps them.
 */
export function trimDoubleClickSpace(clicks: number) {
  const sel = window.getSelection();
  if (clicks !== 2 || !sel || typeof sel.modify !== "function" || !sel.toString().trim()) return;
  // "extend" moves the focus: after a drag to the left it has to be put back at the end.
  const range = sel.getRangeAt(0);
  sel.setBaseAndExtent(range.startContainer, range.startOffset, range.endContainer, range.endOffset);
  for (let extra = sel.toString().length - sel.toString().trimEnd().length; extra > 0; extra -= 1) {
    sel.modify("extend", "backward", "character");
  }
}

function findCodeCell(node: Node | null, container: HTMLElement): HTMLElement | null {
  let current: Node | null = node;
  while (current && current !== container) {
    if (current instanceof HTMLElement && current.hasAttribute("data-diff-code-line")) {
      return current;
    }
    current = current.parentNode;
  }
  return null;
}

function offsetInCodeCell(cell: HTMLElement, targetNode: Node, targetOffset: number): number {
  const probe = document.createRange();
  probe.selectNodeContents(cell);
  probe.setEnd(targetNode, targetOffset);
  // Azure DevOps offsets are 1-based character columns.
  return probe.toString().length + 1;
}

/**
 * Reads the current DOM text selection when it starts and ends inside diff code
 * cells of `container`. Returns null when collapsed or outside the code area.
 */
export function readCodeSelection(container: HTMLElement | null): CodeTextSelection | null {
  if (!container) return null;
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!range.toString()) return null;
  if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) return null;

  const startCell = findCodeCell(range.startContainer, container);
  const endCell = findCodeCell(range.endContainer, container);
  if (!startCell || !endCell) return null;

  // A comment anchor can only describe one revision.
  if (startCell.closest("[data-diff-side]")?.getAttribute("data-diff-side") !==
      endCell.closest("[data-diff-side]")?.getAttribute("data-diff-side")) return null;

  const startIndex = Number(startCell.getAttribute("data-diff-code-line"));
  const endIndex = Number(endCell.getAttribute("data-diff-code-line"));
  if (!Number.isInteger(startIndex) || !Number.isInteger(endIndex)) return null;

  const startOffset = offsetInCodeCell(startCell, range.startContainer, range.startOffset);
  const endOffset = offsetInCodeCell(endCell, range.endContainer, range.endOffset);
  if (startIndex === endIndex && endOffset <= startOffset) return null;
  const side = startCell.closest('[data-diff-side="left"]') ? ("left" as const) : undefined;

  if (startIndex <= endIndex) {
    return { startIndex, endIndex, startOffset, endOffset, side };
  }
  return {
    startIndex: endIndex,
    endIndex: startIndex,
    startOffset: endOffset,
    endOffset: startOffset,
    side,
  };
}

/** Where the last click or selection starts in the code: line index, 0-based offset and the text shown there. */
export function codeCaret(container: HTMLElement | null): { line: number; offset: number; text: string } | null {
  const sel = window.getSelection();
  if (!container || !sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  const cell = container.contains(range.startContainer) ? findCodeCell(range.startContainer, container) : null;
  if (!cell) return null;
  return {
    line: Number(cell.getAttribute("data-diff-code-line")),
    offset: offsetInCodeCell(cell, range.startContainer, range.startOffset) - 1,
    text: cell.textContent ?? "",
  };
}

/**
 * Maps threads that carry column offsets to 0-based `[start, end]` character
 * ranges per diff line index, so commented spans can be highlighted inline.
 */
export function threadHighlightRanges(
  lines: DiffLine[],
  threads: PrThread[],
): Map<number, [number, number][]> {
  const map = new Map<number, [number, number][]>();
  const add = (index: number, len: number, start: number, end: number) => {
    const s = Math.max(0, Math.min(len, start));
    const e = Math.max(s, Math.min(len, end));
    if (e <= s) return;
    map.set(index, [...(map.get(index) ?? []), [s, e]]);
  };

  for (const thread of threads) {
    const isRight = thread.rightLine != null;
    const startLine = isRight ? thread.rightLine : thread.leftLine;
    const endLine = (isRight ? thread.rightLineEnd : thread.leftLineEnd) ?? startLine;
    const startOff = isRight ? thread.rightOffset : thread.leftOffset;
    const endOff = isRight ? thread.rightOffsetEnd : thread.leftOffsetEnd;
    if (startLine == null || endLine == null || startOff == null || endOff == null) continue;
    // Skip default whole-line anchors (offset 1..1 on a single line).
    if (startLine === endLine && endOff <= startOff) continue;

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const num = isRight ? (line.kind !== "del" ? line.targetLine : null) : (line.kind !== "add" ? line.baseLine : null);
      if (num == null || num < startLine || num > endLine) continue;
      const from = num === startLine ? startOff - 1 : 0;
      const len = (isRight ? line.text : oldText(line)).length;
      add(i, len, from, num === endLine ? endOff - 1 : len);
    }
  }
  return map;
}
