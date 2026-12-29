import type { ClosedComments } from "./useFileThreads";
import { DiffRow, type DiffRowShared } from "./DiffRow";
import type { SearchHit, SearchScope } from "./PrDiffSearchBar";
import { useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { lineSelectionRanges, plainSelectionRanges, revealCaretHorizontally } from "./diffCaret";
import type { CodeTextSelection } from "./diffTextSelection";
import type { PrThread } from "@/lib/azdoCommands";
import { useStableHandlers } from "@/lib/useStableHandlers";
import { oneSidedChanges, type DiffLine, type DiffSegment } from "./diffModel";
import { buildDisplayItems, type DisplayItem } from "./splitItems";
import { useDiffWindow } from "./useDiffWindow";
import { useHoldPlace } from "./useHoldPlace";
import type { GapAction, RevealedLines } from "./PrDiffGapBar";
import type { Token } from "./syntax";
import { SplitDivider } from "./SplitDivider";
import { SIDEWAYS_ROOM, SplitScroller } from "./SplitScroller";
import { DEFAULT_CODE_FONT_SIZE, DEFAULT_CODE_LINE_HEIGHT } from "./reviewPrefs";
import type { DiffSide, LineThreads, SideHighlights } from "./threadPlacement";
import "./syntax.css";

/** Syntax tokens per line of each side (null: plain text), and in-line change ranges. */
export type DiffColoring = {
  base: Token[][] | null;
  target: Token[][] | null;
  intraline: Map<number, [number, number][]>;
  /** The file's indent step in columns. */
  indentUnit: number;
};

// Painted via ::after so the opaque line-number gutter never covers the left cursor bar.
const CURSOR_FRAME =
  "relative after:pointer-events-none after:absolute after:inset-0 after:z-[1] after:shadow-[inset_4px_0_0_hsl(var(--primary)),inset_0_1px_0_hsl(var(--primary)/0.75),inset_0_-1px_0_hsl(var(--primary)/0.75)]";
const CURSOR_CONTEXT = `${CURSOR_FRAME} bg-primary/[0.09] dark:bg-primary/[0.16]`;
const SELECTED_RANGE =
  "relative bg-primary/15 after:pointer-events-none after:absolute after:inset-0 after:z-[1] after:shadow-[inset_4px_0_0_hsl(var(--primary))]";

/** What React and the window know a row by: its line, also after lines above it were opened. */
function rowKey(item: DisplayItem, index: number, indexOf: ReadonlyMap<DiffLine, number>): string | number {
  if (item.kind === "bar") return `g${item.chunk.kind}-${item.chunk.id}-${index}`;
  return item.kind === "split" ? item.key : (indexOf.get(item.line) ?? index);
}

/** The line on the left (or only) half of a row and the one on the right; an unchanged line is on both. */
function linesOf(item: DisplayItem, indexOf: ReadonlyMap<DiffLine, number>): [number | null, number | null] {
  if (item.kind === "bar") return [null, null];
  const at = (line: DiffLine | null) => (line ? (indexOf.get(line) ?? null) : null);
  return item.kind === "unified" ? [at(item.line), null] : [at(item.left), at(item.right)];
}

/**
 * The diff body, unified (one column) or split (old left, new right): rows
 * with line numbers, folded gaps, threads under the line they belong to and
 * the new-comment box under the line being commented on. Keyboard handling
 * lives in the review; this only draws the cursor.
 */
export function PrDiffFileView({
  lines,
  segments,
  expandedGaps,
  onGapAction,
  cursor,
  caretCol = null,
  caretMoveSeq,
  keyboardSelection = null,
  jumpSeq,
  selectionRange,
  searchMatches,
  activeSearchHit,
  searchScope = "all",
  threadHighlights,
  side = "right",
  onCallers,
  onPickLine,
  threadsByLine,
  renderThread,
  composerLine,
  composing,
  composer,
  split,
  wrap,
  coloring,
  language,
  splitRatio = 0.5,
  onSplitRatio,
  scrollContainerRef,
  dimmed,
  closed,
  codeFontSize = DEFAULT_CODE_FONT_SIZE,
  codeLineHeight = DEFAULT_CODE_LINE_HEIGHT,
}: {
  lines: DiffLine[];
  segments: DiffSegment[];
  expandedGaps: RevealedLines;
  onGapAction: (id: number, totalRows: number, action: GapAction) => void;
  cursor: number | null;
  caretCol?: number | null;
  caretMoveSeq?: number;
  keyboardSelection?: CodeTextSelection | null;
  jumpSeq?: number;
  selectionRange?: { start: number; end: number } | null;
  searchMatches?: ReadonlyMap<number, SearchHit[]>;
  activeSearchHit?: SearchHit | null;
  searchScope?: SearchScope;
  threadHighlights?: SideHighlights;
  /** The half of the split view the cursor is on; matters on unchanged lines only. */
  side?: DiffSide;
  onCallers: (name: string) => void;
  onPickLine: (index: number, comment: boolean, extend?: boolean, side?: DiffSide) => void;
  threadsByLine: LineThreads;
  renderThread: (thread: PrThread) => ReactNode;
  composerLine: number | null;
  /** What the open comment box is about; its selected columns stay marked while typing. */
  composing?: { startIndex: number; endIndex: number; startOffset?: number; endOffset?: number; side?: DiffSide } | null;
  composer: ReactNode;
  split: boolean;
  wrap: boolean;
  coloring: DiffColoring;
  /** The file's language, for naming the code a folded gap hides. */
  language: string | null;
  /** Share of the width the old (left) side takes in the split view. */
  splitRatio?: number;
  onSplitRatio?: (ratio: number) => void;
  scrollContainerRef?: RefObject<HTMLDivElement | null>;
  /** Lines to fade: only a change repeated across the pull request. */
  dimmed?: ReadonlySet<number>;
  closed?: ClosedComments;
  codeFontSize?: number;
  codeLineHeight?: number;
}) {
  const handlers = useStableHandlers({ onPickLine, onGapAction, onCallers });
  const { indexOf, maxLine } = useMemo(() => {
    const indexOf = new Map<DiffLine, number>();
    lines.forEach((line, index) => indexOf.set(line, index));
    const maxLine = lines.reduce((max, line) => Math.max(max, line.baseLine ?? 0, line.targetLine ?? 0), 0);
    return { indexOf, maxLine };
  }, [lines]);
  // Gutters tightly fit the longest line number (Azure DevOps / Monaco density).
  const digits = `${Math.max(2, String(maxLine).length) + 1}ch`;
  const wraps = wrap;
  const oneSided = useMemo(() => oneSidedChanges(lines), [lines]);
  const shared = useMemo<DiffRowShared>(
    () => ({
      lines, indexOf, digits, split, wraps, splitRatio, coloring, language, oneSided, dimmed, searchMatches, searchScope,
      threadHighlights, threadsByLine, closed, renderThread, composerLine, composing, ...handlers,
    }),
    [lines, indexOf, digits, split, wraps, splitRatio, coloring, language, oneSided, dimmed, searchMatches, searchScope,
      threadHighlights, threadsByLine, closed, renderThread, composerLine, composing, handlers],
  );

  const lineHighlight = (index: number | null, half?: DiffSide) => {
    if (index == null) return "";
    // An unchanged line is on both halves of the split view: mark the one in use.
    if (half && lines[index]?.kind === "context" && half !== side) return "";
    if (selectionRange && index >= selectionRange.start && index <= selectionRange.end) return SELECTED_RANGE;
    if (cursor === index && activeSearchHit?.line !== index) {
      return lines[index]?.kind === "context" ? CURSOR_CONTEXT : CURSOR_FRAME;
    }
    return "";
  };
  const lineCaret = (index: number | null, half?: DiffSide) => {
    if (index == null || cursor !== index || caretCol == null) return null;
    if (half && lines[index]?.kind === "context" && half !== side) return null;
    return caretCol;
  };
  const lineRanges = (index: number | null, mirror: boolean) => {
    if (index == null || !keyboardSelection) return undefined;
    const ranges = split ? lineSelectionRanges(lines, keyboardSelection, index, split, mirror, side) : plainSelectionRanges(lines, keyboardSelection, index);
    return ranges.length ? ranges : undefined;
  };

  // Flatten visible items so very long diffs (> VIRTUALIZE_THRESHOLD) only render the visible window.
  const displayItems = useMemo(
    () => buildDisplayItems(segments, expandedGaps, split, indexOf),
    [segments, expandedGaps, split, indexOf],
  );

  const effectiveLineHeight = codeLineHeight === DEFAULT_CODE_LINE_HEIGHT ? 16 / 12 : codeLineHeight;
  const rowHeight = Math.max(10, Math.round(codeFontSize * effectiveLineHeight));
  const { rootRef, slice, kept, space, virtual } = useDiffWindow(
    scrollContainerRef, lines, displayItems.length, `${split ? "split" : "one"}-${wraps ? "wrap" : "plain"}-${codeFontSize}-${codeLineHeight}`,
    jumpSeq == null && cursor == null ? "passive" : `${cursor ?? ""}:${jumpSeq ?? 0}`,
    () => cursor == null ? -1 : displayItems.findIndex((item) =>
      linesOf(item, indexOf).includes(cursor)),
    (key) => displayItems.findIndex((item, index) => String(rowKey(item, index, indexOf)) === key),
    threadsByLine.size > 0 || composerLine != null,
    rowHeight,
  );
  useHoldPlace(scrollContainerRef, rootRef);
  const revealedCaret = useRef(caretMoveSeq);
  useLayoutEffect(() => {
    if (caretMoveSeq == null || caretMoveSeq === revealedCaret.current) return;
    revealedCaret.current = caretMoveSeq;
    if (!split && !wraps) revealCaretHorizontally(rootRef.current, caretCol === 0);
  }, [caretMoveSeq, caretCol, split, wraps, rootRef]);
  // Rows without the cursor, a selection or the like are the same elements again,
  // so a held arrow key does not go through every drawn row.
  const plainRows = useMemo(() => ({ displayItems, shared, virtual, rows: new Map<number, ReactNode>() }), [displayItems, shared, virtual]).rows;
  const drawRow = (index: number) => {
    const item = displayItems[index];
    const [left, right] = linesOf(item, indexOf);
    const inWindow = index >= slice.start && index < slice.end;
    const isPlain = inWindow && ![left, right].some((line) => line != null && (line === cursor || line === composerLine || line === activeSearchHit?.line
      || (selectionRange && line >= selectionRange.start && line <= selectionRange.end)
      || (keyboardSelection && line >= keyboardSelection.startIndex && line <= keyboardSelection.endIndex)));
    const known = isPlain ? plainRows.get(index) : undefined;
    if (known) return known;
    const drawn = newRow(index, item, left, right, inWindow);
    if (isPlain) plainRows.set(index, drawn);
    return drawn;
  };
  const newRow = (index: number, item: DisplayItem, left: number | null, right: number | null, inWindow: boolean) => {
    const holds = (line: number | null | undefined) => line != null && (line === left || line === right);
    const key = rowKey(item, index, indexOf);
    const row = (
      <DiffRow
        key={key}
        item={item}
        shared={shared}
        cursor={holds(cursor) ? cursor : null}
        leftMark={lineHighlight(left, item.kind === "split" ? "left" : undefined)}
        rightMark={lineHighlight(right, "right")}
        leftCaret={lineCaret(left, item.kind === "split" ? "left" : undefined)}
        rightCaret={lineCaret(right, "right")}
        leftSelected={lineRanges(left, false)}
        rightSelected={lineRanges(right, item.kind === "split" && right === left)}
        activeHit={activeSearchHit && holds(activeSearchHit.line) ? activeSearchHit : null}
        composer={holds(composerLine) ? composer : null}
      />
    );
    if (!virtual) return row;
    return <div key={key} data-row-key={key} data-window-row={inWindow ? index : undefined}>{row}</div>;
  };
  const rows: ReactNode[] = [];
  let next = 0;
  // Every space has a key that keeps the order: React moving a row in the page would take the focus out of it.
  const skipTo = (index: number) => {
    const height = index > next ? space(next, index) : 0;
    const key = next === 0 ? "space-top" : index === displayItems.length ? "space-bottom" : `space-${next}`;
    if (height > 0) rows.push(<div key={key} style={{ height }} aria-hidden="true" />);
  };
  const draw = (index: number) => {
    skipTo(index);
    rows.push(drawRow(index));
    next = index + 1;
  };
  kept.filter((index) => index < slice.start).forEach(draw);
  for (let index = slice.start; index < slice.end; index += 1) draw(index);
  kept.filter((index) => index >= slice.end).forEach(draw);
  skipTo(displayItems.length);

  const codeStyle =
    codeFontSize !== DEFAULT_CODE_FONT_SIZE || codeLineHeight !== DEFAULT_CODE_LINE_HEIGHT
      ? {
          ...(codeFontSize !== DEFAULT_CODE_FONT_SIZE ? { fontSize: `${codeFontSize}px` } : {}),
          // Whole pixels, as tall as the rows not drawn yet are taken to be.
          lineHeight: String(rowHeight / codeFontSize),
        }
      : undefined;

  return (
    <div ref={rootRef} style={codeStyle} className={`relative py-0.5 font-code text-code ${wraps || split ? "" : "w-max min-w-full"} ${split && !wraps ? SIDEWAYS_ROOM : ""}`}>
      {split && onSplitRatio ? <SplitDivider ratio={splitRatio} onChange={onSplitRatio} /> : null}
      {rows}
      {split && !wraps ? <SplitScroller rootRef={rootRef} lines={lines} ratio={splitRatio} digits={digits} closed={closed} activeHit={activeSearchHit ?? null} caretMoveSeq={caretMoveSeq} /> : null}
    </div>
  );
}
