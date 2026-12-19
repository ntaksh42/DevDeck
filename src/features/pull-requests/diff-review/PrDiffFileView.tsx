import { renderSearchHits } from "./renderSearchHits";
import type { SearchHit, SearchScope } from "./PrDiffSearchBar";
import { ChangeBadge } from "./ChangeBadge";
import { Fragment, useEffect, useState, type ReactNode, type RefObject } from "react";
import type { PrThread } from "@/lib/azdoCommands";
import { enclosingDeclaration, pairSplitRows, type DiffLine, type DiffSegment } from "./diffModel";
import { computeRowWindow, VIRTUALIZE_THRESHOLD } from "./diffWindow";
import { markRanges, type Token } from "./syntax";
import { SplitDivider } from "./SplitDivider";
import { symbols } from "./callers";
import { threadSide, type DiffSide, type LineThreads, type SideHighlights } from "./threadPlacement";
import "./syntax.css";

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

const CHANGED: Record<DiffLine["kind"], string> = {
  context: "",
  add: "diff-changed rounded-sm bg-success/25",
  del: "diff-changed rounded-sm bg-destructive/25",
};

const ROW_BG: Record<DiffLine["kind"], string> = {
  context: "",
  add: "bg-success/10",
  del: "bg-destructive/10",
};
// The side with no line: a faint wash, quieter than the code beside it.
const EMPTY_CELL = "bg-muted/50 bg-[repeating-linear-gradient(135deg,transparent_0_7px,hsl(var(--border)/0.28)_7px_8px)]";
const CURSOR = "shadow-[inset_3px_0_0_hsl(var(--primary))] ring-1 ring-inset ring-primary/40";
const SELECTED_RANGE = "bg-primary/15 shadow-[inset_3px_0_0_hsl(var(--primary))]";
const GUTTER_BG: Record<DiffLine["kind"], string> = {
  context: "bg-muted/60",
  add: "bg-success/15",
  del: "bg-destructive/15",
};
const SIGN: Record<DiffLine["kind"], string> = { context: "", add: "+", del: "−" };

/**
 * Wrapped lines continue under the code's own indent plus two columns, not at
 * the left edge: padding moves every line in, a negative first-line indent
 * puts the first line back.
 */
export function hangingIndent(text: string): { paddingLeft: string; textIndent: string } | undefined {
  const lead = /^[ \t]*/.exec(text)?.[0] ?? "";
  const columns = [...lead].reduce((sum, char) => sum + (char === "\t" ? 4 : 1), 0) + 2;
  // Cap it so a deeply indented line still has room to wrap.
  const indent = Math.min(columns, 40);
  return { paddingLeft: `calc(0.25rem + ${indent}ch)`, textIndent: `-${indent}ch` };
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
  onExpandGap,
  cursor,
  changeLabel,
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
}: {
  lines: DiffLine[];
  segments: DiffSegment[];
  expandedGaps: ReadonlySet<number>;
  onExpandGap: (id: number) => void;
  cursor: number | null;
  changeLabel?: string | null;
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
}) {
  const [scrollState, setScrollState] = useState({ top: 0, height: 800, cursor: null as number | null });
  useEffect(() => {
    const el = scrollContainerRef?.current;
    if (!el || lines.length <= VIRTUALIZE_THRESHOLD) return;
    const update = () => setScrollState({ top: el.scrollTop, height: el.clientHeight || 800, cursor });
    update();
    el.addEventListener("scroll", update, { passive: true });
    return () => el.removeEventListener("scroll", update);
  }, [scrollContainerRef, lines, cursor]);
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
  const indexOf = new Map<DiffLine, number>();
  lines.forEach((line, index) => indexOf.set(line, index));
  const maxLine = lines.reduce((max, line) => Math.max(max, line.baseLine ?? 0, line.targetLine ?? 0), 0);
  // Gutters tightly fit the longest line number (Azure DevOps / Monaco density).
  const digits = `${Math.max(2, String(maxLine).length) + 1}ch`;
  const gutter = { width: digits };
  const buttonGutter = { width: `calc(${digits} + 0.75rem)` };
  // Split view always wraps: two sideways-scrolling halves would drift apart.
  const wraps = wrap || split;
  const codeClass = `diff-code min-w-0 flex-1 pl-1 pr-3 [tab-size:4] ${wraps ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre"}`;

  const isMoved = (line: DiffLine) => coloring.moves.has(indexOf.get(line) ?? -1);
  const rowBg = (line: DiffLine) => (isMoved(line) ? "bg-info/10" : ROW_BG[line.kind]);
  const lineHighlight = (index: number, half?: DiffSide) => {
    // An unchanged line is on both halves of the split view: mark the one in use.
    if (half && lines[index]?.kind === "context" && half !== side) return "";
    if (selectionRange && index >= selectionRange.start && index <= selectionRange.end) return SELECTED_RANGE;
    if (cursor === index && activeSearchHit?.line !== index) return CURSOR;
    return "";
  };
  const movedTitle = (line: DiffLine) => {
    const other = coloring.moves.get(indexOf.get(line) ?? -1);
    if (other == null) return undefined;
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
            className="absolute left-0.5 top-0.5 z-10 hidden h-3.5 w-3.5 items-center justify-center rounded bg-primary text-[10px] leading-none text-primary-foreground shadow group-hover/cell:flex"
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

  /** The line's text as colored pieces, falling back to plain text if the tokens do not match it. */
  function pieces(line: DiffLine, index: number, mirror: boolean) {
    const side = line.kind === "del" ? coloring.base : coloring.target;
    const number = line.kind === "del" ? line.baseLine : line.targetLine;
    let tokens = side && number != null ? side[number - 1] : undefined;
    if (!tokens || tokens.map((token) => token.text).join("") !== line.text) tokens = [{ text: line.text, cls: "" }];
    const marked = markRanges(tokens, coloring.intraline.get(index) ?? []);
    const sides: DiffSide[] = split && line.kind === "context" ? [mirror ? "right" : "left"] : ["left", "right"];
    const commentRanges = sides.flatMap((half) => threadHighlights?.[half].get(index) ?? []);
    const names = symbols(line.text);
    let offset = 0;
    function link(text: string) {
      const start = offset;
      offset += text.length;
      const parts = [];
      let pos = start;
      for (const match of names) {
        const from = Math.max(start, match.index);
        const to = Math.min(offset, match.index + match[0].length);
        if (from >= to) continue;
        parts.push(line.text.slice(pos, from));
        parts.push(<span key={from} title={"呼び出し元候補 · " + match[0] + " · Shift+F12"}
          className="cursor-pointer hover:underline hover:decoration-primary"
          onClick={e => {
            if (!e.shiftKey && !window.getSelection()?.toString()) onCallers(match[0]);
          }}>{line.text.slice(from, to)}</span>);
        pos = to;
      }
      return parts.length ? [...parts, line.text.slice(pos, offset)] : text;
    }
    const baseTokens = marked.map((piece) => ({
      ...piece,
      cls: `${piece.cls} ${piece.changed ? CHANGED[line.kind] : ""}`.trim(),
    }));
    const styled = commentRanges.length === 0 ? baseTokens : markRanges(baseTokens, commentRanges).map((piece) => ({
      ...piece,
      cls: piece.changed
        ? `${piece.cls} rounded-xs bg-primary/10 underline decoration-primary/70 decoration-2 underline-offset-2`
        : piece.cls,
    }));
    // An unchanged line shows on both halves of the split view; mark only the searched one.
    const unsearched = split && line.kind === "context" && searchScope === (mirror ? "before" : "after");
    const selected = composingRange(index, mirror);
    const shown = selected.length === 0 ? styled : markRanges(styled, selected).map((piece) => ({
      ...piece,
      cls: piece.changed ? `${piece.cls} diff-selected` : piece.cls,
    }));
    const hits = unsearched ? undefined : searchMatches?.get(index);
    if (hits) return renderSearchHits(shown, hits, activeSearchHit, link);
    return shown.map((piece, at) => <span key={at} className={piece.cls} style={piece.style}>{link(piece.text)}</span>);
  }

  /** VS Code-style vertical lines at each indent step, under the text. */
  function guideLines(index: number) {
    const level = coloring.guides.levels[index] ?? 0;
    if (level <= 0) return null;
    return Array.from({ length: level }, (_, step) => (
      <span
        key={step}
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 border-l border-foreground/20"
        style={{ left: `calc(0.25rem + ${step * coloring.guides.unit}ch)` }}
      />
    ));
  }

  function code(line: DiffLine, mirror = false) {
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
          style={wraps ? hangingIndent(line.text) : undefined}
        >
          {guideLines(indexOf.get(line) ?? 0)}
          {line.text ? pieces(line, indexOf.get(line) ?? 0, mirror) : " "}
          {!mirror && changeLabel && indexOf.get(line) === cursor && <ChangeBadge label={changeLabel} />}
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
          <div key={thread.id} className="my-1.5 max-w-3xl pr-3">
            {renderThread(thread)}
          </div>
        ))}
        {composerLine === index && (!half || half === composerSide) ? <div className="my-1.5 max-w-3xl pr-3">{composer}</div> : null}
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
            <span className="block truncate px-3 font-sans text-2xs leading-[1.45] text-muted-foreground">{emptyLabel}</span>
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
            <div className={`min-w-0 ${leftFill}`} style={{ ...sideStyle("left"), paddingLeft: `calc(${digits} + 2.25rem)` }}>
              {leftExtras}
            </div>
            <div className={`min-w-0 ${rightFill}`} style={{ ...sideStyle("right"), paddingLeft: `calc(${digits} + 2.25rem)` }}>
              {rightExtras}
            </div>
          </div>
        ) : null}
      </Fragment>
    );
  }

  // Flatten visible items so very long diffs (> VIRTUALIZE_THRESHOLD) only render the visible window.
  type DisplayItem =
    | { kind: "gap"; id: number; rows: DiffLine[] }
    | { kind: "unified"; line: DiffLine }
    | { kind: "split"; left: DiffLine | null; right: DiffLine | null; key: number; emptyLabel?: string };

  const displayItems: DisplayItem[] = [];
  for (const segment of segments) {
    if (segment.kind === "gap" && !expandedGaps.has(segment.id)) {
      displayItems.push({ kind: "gap", id: segment.id, rows: segment.rows });
      continue;
    }
    if (!split) {
      for (const line of segment.rows) displayItems.push({ kind: "unified", line });
    } else {
      const pairs = pairSplitRows(segment.rows);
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
        displayItems.push({
          kind: "split",
          left: pair.left,
          right: pair.right,
          key: indexOf.get((pair.left ?? pair.right) as DiffLine) ?? at,
          emptyLabel,
        });
      });
    }
  }

  // Pin only during a jump. Wheel scrolling must not render every row back to the cursor.
  const pinnedRow =
    cursor == null || scrollState.cursor === cursor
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
    <div className={`relative py-0.5 font-mono text-xs leading-[1.45] ${wraps ? "" : "w-max min-w-full"}`}>
      {split && onSplitRatio ? <SplitDivider ratio={splitRatio} onChange={onSplitRatio} /> : null}
      {windowSlice.topPadding > 0 ? <div style={{ height: windowSlice.topPadding }} aria-hidden="true" /> : null}
      {visibleItems.map((item, position) => {
        if (item.kind === "unified") return unifiedRow(item.line);
        if (item.kind === "split") return splitRow(item.left, item.right, item.key, item.emptyLabel);
        return (
          <button
            key={`g${item.id}-${position}`}
            type="button"
            className="sticky left-0 flex h-6 w-full items-center gap-2 border-y border-info/20 bg-info/10 px-3 text-left font-sans text-xs text-link hover:bg-info/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            onClick={() => onExpandGap(item.id)}
          >
            <span aria-hidden="true" className="font-mono text-muted-foreground">⋯</span>
            Show {item.rows.length} unchanged {item.rows.length === 1 ? "line" : "lines"}
            {(() => {
              const last = indexOf.get(item.rows[item.rows.length - 1]) ?? 0;
              const scope = enclosingDeclaration(lines, last, language);
              return scope ? <span className="min-w-0 truncate font-mono text-muted-foreground">· {scope}</span> : null;
            })()}
          </button>
        );
      })}
      {windowSlice.bottomPadding > 0 ? <div style={{ height: windowSlice.bottomPadding }} aria-hidden="true" /> : null}
    </div>
  );
}
