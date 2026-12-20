import { ClosedCommentMark } from "./ClosedCommentMark";
import type { ClosedComments } from "./useFileThreads";
import { DiffCodeText, hangingIndent, indentScale } from "./DiffCodeText";
import type { SearchHit, SearchScope } from "./PrDiffSearchBar";
import { Fragment, useCallback, useMemo, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { PrThread } from "@/lib/azdoCommands";
import { pairSplitRows, type DiffLine, type DiffSegment } from "./diffModel";
import { computeRowWindow, VIRTUALIZE_THRESHOLD } from "./diffWindow";
import {
  expandSegmentsWithGaps,
  PrDiffGapBar,
  type ExpandedChunk,
  type GapAction,
  type GapExpansionMap,
} from "./PrDiffGapBar";
import type { ElsewhereLine } from "./crossFile";
import { LineEndMarks } from "./LineEndMarks";
import type { Token } from "./syntax";
import { SplitDivider } from "./SplitDivider";
import { threadSide, type DiffSide, type LineThreads, type SideHighlights } from "./threadPlacement";
import { useLatestRef } from "@/lib/useLatestRef";
import "./syntax.css";

const NO_RANGES: [number, number][] = [];

/** Syntax tokens per line of each side (null: plain text), and in-line change ranges. */
export type DiffColoring = {
  base: Token[][] | null;
  target: Token[][] | null;
  intraline: Map<number, [number, number][]>;
  /** Lines moved within the file: index → line number on the other side. */
  moves: Map<number, number>;
  /** Indent guides: the file's indent step in columns and guide count per line. */
  guides: { unit: number; levels: number[] };
};

const ROW_BG: Record<DiffLine["kind"], string> = {
  context: "",
  add: "bg-success/10",
  del: "bg-destructive/10",
};
// The side with no line: a faint wash, quieter than the code beside it.
const EMPTY_CELL = "bg-muted/50 bg-[repeating-linear-gradient(135deg,transparent_0_7px,hsl(var(--border)/0.28)_7px_8px)]";
// Painted via ::after so the opaque line-number gutter never covers the left cursor bar.
const CURSOR_FRAME =
  "relative after:pointer-events-none after:absolute after:inset-0 after:z-[1] after:shadow-[inset_4px_0_0_hsl(var(--primary)),inset_0_1px_0_hsl(var(--primary)/0.75),inset_0_-1px_0_hsl(var(--primary)/0.75)]";
const CURSOR_CONTEXT = `${CURSOR_FRAME} bg-primary/[0.09] dark:bg-primary/[0.16]`;
const SELECTED_RANGE =
  "relative bg-primary/15 after:pointer-events-none after:absolute after:inset-0 after:z-[1] after:shadow-[inset_4px_0_0_hsl(var(--primary))]";
const GUTTER_BG: Record<DiffLine["kind"], string> = {
  context: "bg-muted/60",
  add: "bg-success/15",
  del: "bg-destructive/15",
};
const SIGN: Record<DiffLine["kind"], string> = { context: "", add: "+", del: "−" };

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
  elsewhere,
  closed,
}: {
  lines: DiffLine[];
  segments: DiffSegment[];
  expandedGaps: GapExpansionMap;
  onGapAction: (id: number, totalRows: number, action: GapAction) => void;
  cursor: number | null;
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
  /** Lines moved to or from another file; one edited on the way keeps its add / remove colors. */
  elsewhere?: ReadonlyMap<number, ElsewhereLine>;
  closed?: ClosedComments;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const jumpKey = `${cursor ?? ""}:${jumpSeq ?? 0}`;
  const [scrollState, setScrollState] = useState({ top: 0, height: 800, jumpKey: "" });
  useEffect(() => {
    const el = scrollContainerRef?.current;
    if (!el || lines.length <= VIRTUALIZE_THRESHOLD) return;
    const update = () => {
      // Other files or notices may come before these lines in the scroll area.
      const above = rootRef.current ? rootRef.current.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop : 0;
      setScrollState({ top: Math.max(0, el.scrollTop - above), height: el.clientHeight || 800, jumpKey });
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    return () => el.removeEventListener("scroll", update);
  }, [scrollContainerRef, lines, jumpKey]);
  const composerSide = composing?.side ?? "right";
  /** The columns of line `index` that the open comment box was started on. */
  function composingRange(index: number, mirror: boolean): [number, number][] {
    if (composing?.startOffset == null || composing.endOffset == null) return [];
    const { startIndex, endIndex, startOffset, endOffset } = composing;
    const kind = lines[index].kind;
    // Same rule as the anchor: a selection of removed lines only is on the old file, whichever view.
    const left = composerSide === "left" || lines.slice(startIndex, endIndex + 1).every((line) => line.kind === "del");
    if (index < startIndex || index > endIndex || kind === (left ? "add" : "del")) return [];
    if (split && kind === "context" && mirror === left) return [];
    return [[index === startIndex ? startOffset - 1 : 0, index === endIndex ? endOffset - 1 : lines[index].text.length]];
  }
  const { indexOf, maxLine } = useMemo(() => {
    const indexOf = new Map<DiffLine, number>();
    lines.forEach((line, index) => indexOf.set(line, index));
    const maxLine = lines.reduce((max, line) => Math.max(max, line.baseLine ?? 0, line.targetLine ?? 0), 0);
    return { indexOf, maxLine };
  }, [lines]);
  const callers = useLatestRef(onCallers);
  const showCallers = useCallback((name: string) => callers.current(name), [callers]);
  // Gutters tightly fit the longest line number (Azure DevOps / Monaco density).
  const digits = `${Math.max(2, String(maxLine).length) + 1}ch`;
  const gutter = { width: digits };
  const buttonGutter = { width: `calc(${digits} + 1rem)` };
  // Split view always wraps: two sideways-scrolling halves would drift apart.
  const wraps = wrap || split;
  const codeClass = `diff-code min-w-0 flex-1 pl-1 pr-3 [tab-size:4] ${wraps ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre"}`;

  const isMoved = (line: DiffLine) => {
    const index = indexOf.get(line) ?? -1;
    const other = elsewhere?.get(index);
    return coloring.moves.has(index) || (!!other && !other.edit);
  };
  const rowBg = (line: DiffLine) =>
    `${isMoved(line) ? "bg-info/10" : ROW_BG[line.kind]} ${dimmed?.has(indexOf.get(line) ?? -1) ? "opacity-40" : ""}`;
  const lineHighlight = (index: number, half?: DiffSide) => {
    // An unchanged line is on both halves of the split view: mark the one in use.
    if (half && lines[index]?.kind === "context" && half !== side) return "";
    if (selectionRange && index >= selectionRange.start && index <= selectionRange.end) return SELECTED_RANGE;
    if (cursor === index && activeSearchHit?.line !== index) {
      return lines[index]?.kind === "context" && !isMoved(lines[index]) ? CURSOR_CONTEXT : CURSOR_FRAME;
    }
    return "";
  };
  const movedTitle = (line: DiffLine) => {
    const other = coloring.moves.get(indexOf.get(line) ?? -1);
    if (other == null) return elsewhere?.get(indexOf.get(line) ?? -1)?.title;
    return line.kind === "del" ? `Moved to line ${other}` : `Moved from line ${other}`;
  };

  function number(line: DiffLine, value: number | null, index: number, withButton: boolean, half?: DiffSide) {
    return (
      <span
        style={withButton || split ? buttonGutter : gutter}
        className={`relative shrink-0 select-none border-r border-border/60 pr-1.5 text-right tabular-nums text-muted-foreground ${isMoved(line) ? "bg-info/15" : GUTTER_BG[line.kind]}`}
      >
        {withButton ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label={`Comment on line ${line.targetLine ?? line.baseLine}`}
            title="Comment on this line (C)"
            className="absolute left-0.5 top-1/2 z-10 hidden h-3.5 w-3.5 -translate-y-1/2 items-center justify-center rounded-sm bg-primary/90 text-[10px] leading-none text-primary-foreground shadow-sm group-hover/cell:flex group-focus-within/cell:flex"
            onMouseDown={(event) => {
              event.stopPropagation();
              // Keep the click from taking focus away from the comment box it opens.
              event.preventDefault();
              onPickLine(index, true, event.shiftKey, half);
            }}
          >
            +
          </button>
        ) : null}
        {value ?? ""}
      </span>
    );
  }

  /** The line's text as colored pieces; see DiffCodeText. */
  function pieces(line: DiffLine, index: number, mirror: boolean) {
    const tokens = line.kind === "del" ? coloring.base : coloring.target;
    const number = line.kind === "del" ? line.baseLine : line.targetLine;
    const sides: DiffSide[] = split && line.kind === "context" ? [mirror ? "right" : "left"] : ["left", "right"];
    // An unchanged line shows on both halves of the split view; mark only the searched one.
    const unsearched = split && line.kind === "context" && searchScope === (mirror ? "before" : "after");
    const comments = sides.flatMap((half) => threadHighlights?.[half].get(index) ?? []);
    const selected = composingRange(index, mirror);
    return (
      <DiffCodeText
        line={line}
        tokens={number != null ? tokens?.[number - 1] : undefined}
        intraline={elsewhere?.get(index)?.edit?.ranges ?? coloring.intraline.get(index)}
        commentRanges={comments.length ? comments : NO_RANGES}
        selected={selected.length ? selected : NO_RANGES}
        hits={unsearched ? undefined : searchMatches?.get(index)}
        activeHit={activeSearchHit}
        glueLead={wraps}
        onCallers={showCallers}
      />
    );
  }

  /** VS Code-style vertical lines at each indent step, under the text. */
  function guideLines(index: number, limit: string | undefined) {
    const level = coloring.guides.levels[index] ?? 0;
    if (level <= 0) return null;
    // Clipped at the wrap indent, so guides never cross a wrapped row's text.
    return (
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 overflow-hidden" style={{ width: limit ?? "100%" }}>
        {Array.from({ length: level }, (_, step) => (
          <span
            key={step}
            className="absolute inset-y-0 border-l border-foreground/20"
            style={{ left: `calc(0.25rem + ${step * coloring.guides.unit * (wraps ? indentScale(coloring.guides.unit) : 1)}ch)` }}
          />
        ))}
      </span>
    );
  }

  function code(line: DiffLine, mirror = false) {
    const indent = wraps ? hangingIndent(line.text, indentScale(coloring.guides.unit)) : null;
    return (
      <>
        <span
          aria-hidden="true"
          className={`w-4 shrink-0 select-none text-center font-semibold ${
            isMoved(line) ? "text-info" : line.kind === "add" ? "text-success" : "text-destructive"
          }`}
          title={movedTitle(line)}
        >
          {isMoved(line) ? (line.kind === "del" ? "↗" : "↘") : SIGN[line.kind]}
        </span>
        <span
          data-diff-code-line={indexOf.get(line) ?? 0}
          className={`relative ${codeClass}`}
          style={indent ? { paddingLeft: indent.paddingLeft, textIndent: indent.textIndent } : undefined}
        >
          {guideLines(indexOf.get(line) ?? 0, indent?.guideLimit)}
          {line.text ? pieces(line, indexOf.get(line) ?? 0, mirror) : " "}
          <LineEndMarks line={line} moved={elsewhere?.get(indexOf.get(line) ?? -1)} />
          <ClosedCommentMark closed={closed} index={indexOf.get(line) ?? 0} half={split && line.kind === "context" ? (mirror ? "right" : "left") : null} />
        </span>
      </>
    );
  }

  function extras(index: number | null, half?: DiffSide) {
    if (index == null) return null;
    const all = threadsByLine.get(index);
    const threads = half ? all?.filter((thread) => threadSide(thread) === half) : all;
    return (
      <>
        {threads?.map((thread) => (
          <div key={thread.id} className="my-0.5 max-w-3xl pr-3">
            {renderThread(thread)}
          </div>
        ))}
        {composerLine === index && (!half || half === composerSide) ? <div className="my-0.5 max-w-3xl pr-3">{composer}</div> : null}
      </>
    );
  }

  function unifiedRow(line: DiffLine) {
    const index = indexOf.get(line) ?? 0;
    const below = extras(index);
    return (
      <Fragment key={index}>
        <div
          data-diff-line={index}
          data-diff-cursor={cursor === index ? "true" : undefined}
          className={`group/cell flex ${rowBg(line)} ${lineHighlight(index)}`}
          title={movedTitle(line)}
          onMouseDown={(event) => onPickLine(index, false, event.shiftKey)}
        >
          {number(line, line.baseLine, index, false)}
          {number(line, line.targetLine, index, true)}
          {code(line)}
        </div>
        {threadsByLine.has(index) || composerLine === index ? (
          <div className="font-sans" style={{ paddingLeft: `calc(${digits} * 2 + 2.5rem)` }}>
            {below}
          </div>
        ) : null}
      </Fragment>
    );
  }

  const sideStyle = (side: "left" | "right") => ({ flex: `${side === "left" ? splitRatio : 1 - splitRatio} 1 0%` });

  function half(line: DiffLine | null, at: DiffSide, emptyLabel?: string) {
    if (!line) {
      return (
        <div className={`min-w-0 ${EMPTY_CELL}`} style={sideStyle(at)} aria-hidden="true">
          {emptyLabel ? (
            <span className="block truncate px-3 font-sans text-2xs leading-[1.3] text-muted-foreground">{emptyLabel}</span>
          ) : null}
        </div>
      );
    }
    const index = indexOf.get(line) ?? 0;
    const value = at === "left" ? line.baseLine : line.targetLine;
    return (
      <div
        data-diff-line={index}
        data-diff-side={at}
        data-diff-cursor={cursor === index ? "true" : undefined}
        className={`group/cell flex min-w-0 ${rowBg(line)} ${lineHighlight(index, at)}`}
        style={sideStyle(at)}
        title={movedTitle(line)}
        onMouseDown={(event) => onPickLine(index, false, event.shiftKey, at)}
      >
        {number(line, value, index, true, at)}
        {code(line)}
      </div>
    );
  }

  function splitRow(left: DiffLine | null, right: DiffLine | null, key: number, emptyLabel?: string) {
    const leftIndex = left ? (indexOf.get(left) ?? null) : null;
    const rightIndex = right && right !== left ? (indexOf.get(right) ?? null) : null;
    const hasExtras = [leftIndex, rightIndex].some((i) => i != null && (threadsByLine.has(i) || composerLine === i));
    // An unchanged line is one line on both sides: its threads go on the new side.
    const unchanged = left != null && left === right;
    const leftExtras = extras(leftIndex, unchanged ? "left" : undefined);
    const rightExtras = unchanged ? extras(leftIndex, "right") : extras(rightIndex);
    // Like Azure DevOps, hatch the half that only makes room for the other one's thread.
    const occupied = (index: number | null, half?: DiffSide) =>
      index != null &&
      ((threadsByLine.get(index)?.some((thread) => !half || threadSide(thread) === half) ?? false) ||
        (composerLine === index && (!half || half === composerSide)));
    const leftFill = occupied(leftIndex, unchanged ? "left" : undefined) ? "" : EMPTY_CELL;
    const rightFill = (unchanged ? occupied(leftIndex, "right") : occupied(rightIndex)) ? "" : EMPTY_CELL;
    return (
      <Fragment key={key}>
        <div className="flex divide-x divide-border">
          {half(left, "left", emptyLabel)}
          {left && left === right ? (
            <div
              data-diff-line-mirror={leftIndex ?? undefined}
              data-diff-side="right"
              data-diff-cursor={leftIndex != null && cursor === leftIndex ? "true" : undefined}
              className={`group/cell flex min-w-0 ${leftIndex != null ? lineHighlight(leftIndex, "right") : ""}`}
              style={sideStyle("right")}
              onMouseDown={(event) => leftIndex != null && onPickLine(leftIndex, false, event.shiftKey, "right")}
            >
              {number(left, left.targetLine, leftIndex ?? 0, true, "right")}
              {code(left, true)}
            </div>
          ) : (
            half(right, "right", emptyLabel)
          )}
        </div>
        {hasExtras ? (
          <div className="flex divide-x divide-border font-sans">
            {/* Padding sits on an inner box: on the flex item it would shift the split line away from the rows'. */}
            <div className={`min-w-0 ${leftFill}`} style={sideStyle("left")}>
              <div className="pl-2">{leftExtras}</div>
            </div>
            <div className={`min-w-0 ${rightFill}`} style={sideStyle("right")}>
              <div className="pl-2">{rightExtras}</div>
            </div>
          </div>
        ) : null}
      </Fragment>
    );
  }

  // Flatten visible items so very long diffs (> VIRTUALIZE_THRESHOLD) only render the visible window.
  type DisplayItem =
    | { kind: "bar"; chunk: Extract<ExpandedChunk, { kind: "gapBar" | "foldBar" }> }
    | { kind: "unified"; line: DiffLine }
    | { kind: "split"; left: DiffLine | null; right: DiffLine | null; key: number; emptyLabel?: string };

  const displayItems = useMemo(() => {
    const items: DisplayItem[] = [];
    for (const chunk of expandSegmentsWithGaps(segments, expandedGaps)) {
      if (chunk.kind !== "rows") {
        items.push({ kind: "bar", chunk });
        continue;
      }
      if (!split) {
        for (const line of chunk.rows) items.push({ kind: "unified", line });
      } else {
        const pairs = pairSplitRows(chunk.rows);
        const runLength = (from: number, side: "left" | "right") => {
          let end = from;
          while (end < pairs.length && !pairs[end][side]) end += 1;
          return end - from;
        };
        pairs.forEach((pair, at) => {
          let emptyLabel: string | undefined;
          const previous = pairs[at - 1];
          if (!pair.left && (at === 0 || previous.left)) {
            const count = runLength(at, "left");
            emptyLabel = `${count} ${count === 1 ? "line" : "lines"} added →`;
          } else if (!pair.right && (at === 0 || previous.right)) {
            const count = runLength(at, "right");
            emptyLabel = `← ${count} ${count === 1 ? "line" : "lines"} removed`;
          }
          items.push({
            kind: "split",
            left: pair.left,
            right: pair.right,
            key: indexOf.get((pair.left ?? pair.right) as DiffLine) ?? at,
            emptyLabel,
          });
        });
      }
    }
    return items;
  }, [segments, expandedGaps, split, indexOf]);

  // Pin only during a jump. Wheel scrolling must not render every row back to the cursor.
  const pinnedRow =
    displayItems.length <= VIRTUALIZE_THRESHOLD || cursor == null || scrollState.jumpKey === jumpKey
      ? null
      : displayItems.findIndex(
          (item) =>
            (item.kind === "unified" && indexOf.get(item.line) === cursor) ||
            (item.kind === "split" &&
              ((item.left && indexOf.get(item.left) === cursor) ||
                (item.right && indexOf.get(item.right) === cursor))),
        );
  const windowSlice = computeRowWindow(
    displayItems.length,
    scrollState.top,
    scrollState.height,
    pinnedRow != null && pinnedRow >= 0 ? pinnedRow : null,
  );
  const visibleItems = displayItems.slice(windowSlice.start, windowSlice.end);

  return (
    <div ref={rootRef} className={`relative py-0.5 font-mono text-xs leading-[1.3] ${wraps ? "" : "w-max min-w-full"}`}>
      {split && onSplitRatio ? <SplitDivider ratio={splitRatio} onChange={onSplitRatio} /> : null}
      {windowSlice.topPadding > 0 ? <div style={{ height: windowSlice.topPadding }} aria-hidden="true" /> : null}
      {visibleItems.map((item, position) => {
        if (item.kind === "unified") return unifiedRow(item.line);
        if (item.kind === "split") return splitRow(item.left, item.right, item.key, item.emptyLabel);
        return (
          <PrDiffGapBar
            key={`g${item.chunk.kind}-${item.chunk.id}-${position}`}
            chunk={item.chunk}
            lines={lines}
            indexOf={indexOf}
            language={language}
            onGapAction={onGapAction}
          />
        );
      })}
      {windowSlice.bottomPadding > 0 ? <div style={{ height: windowSlice.bottomPadding }} aria-hidden="true" /> : null}
    </div>
  );
}
