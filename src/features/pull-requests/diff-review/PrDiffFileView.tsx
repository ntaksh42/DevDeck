import { Fragment, useEffect, useState, type ReactNode, type RefObject } from "react";
import type { PrThread } from "@/lib/azdoCommands";
import { enclosingDeclaration, pairSplitRows, type DiffLine, type DiffSegment } from "./diffModel";
import { computeRowWindow, VIRTUALIZE_THRESHOLD } from "./diffWindow";
import { markRanges, type Token } from "./syntax";
import { SplitDivider } from "./SplitDivider";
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
const SEARCH_MATCH = "ring-1 ring-inset ring-warning/60 bg-warning/15";
const SEARCH_ACTIVE = "ring-2 ring-inset ring-warning bg-warning/25";
const GUTTER_BG: Record<DiffLine["kind"], string> = {
  context: "bg-muted/60",
  add: "bg-success/15",
  del: "bg-destructive/15",
};
const SIGN: Record<DiffLine["kind"], string> = { context: "", add: "+", del: "−" };

export type LineThreads = Map<number, PrThread[]>;

/** The leading whitespace of a line and its width in columns (tab = 4). */
export function leadOf(text: string): { length: number; columns: number } {
  const lead = /^[ \t]*/.exec(text)?.[0] ?? "";
  return { length: lead.length, columns: [...lead].reduce((sum, char) => sum + (char === "\t" ? 4 : 1), 0) };
}

/**
 * How a wrapped line is indented. The leading spaces stay in the text (so a
 * copy keeps them) but are drawn at zero width; the indent comes from CSS
 * instead, capped at a share of the cell so a deep line in a narrow column
 * keeps its text in view. Continuation rows hang two columns further in.
 * `guideLimit` is where indent guides must stop so they never cross text.
 */
export function hangingIndent(text: string): { paddingLeft: string; textIndent: string; guideLimit: string } {
  const { columns } = leadOf(text);
  const hang = `min(${columns + 2}ch, 35%)`;
  const first = `min(${columns}ch, max(0px, 35% - 2ch))`;
  return {
    paddingLeft: `calc(0.25rem + ${hang})`,
    textIndent: `calc(${first} - ${hang})`,
    guideLimit: `calc(0.25rem + ${first})`,
  };
}

/** The line a thread is anchored to, as an index into `lines`; null when not found. */
export function threadLineIndex(lines: DiffLine[], thread: PrThread): number | null {
  if (thread.rightLine != null) {
    const index = lines.findIndex((line) => line.kind !== "del" && line.targetLine === thread.rightLine);
    if (index >= 0) return index;
  }
  if (thread.leftLine != null) {
    const index = lines.findIndex((line) => line.kind !== "add" && line.baseLine === thread.leftLine);
    if (index >= 0) return index;
  }
  return null;
}

/** Groups a file's threads by the line they sit on; the rest go to `unplaced`. */
export function placeThreads(lines: DiffLine[], threads: PrThread[]) {
  const byLine: LineThreads = new Map();
  const unplaced: PrThread[] = [];
  for (const thread of threads) {
    const index = threadLineIndex(lines, thread);
    if (index == null) {
      unplaced.push(thread);
      continue;
    }
    byLine.set(index, [...(byLine.get(index) ?? []), thread]);
  }
  return { byLine, unplaced };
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
  selectionRange,
  searchMatches,
  activeSearchLine,
  threadHighlights,
  onPickLine,
  threadsByLine,
  renderThread,
  composerLine,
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
  selectionRange?: { start: number; end: number } | null;
  searchMatches?: ReadonlySet<number>;
  activeSearchLine?: number | null;
  threadHighlights?: ReadonlyMap<number, [number, number][]>;
  onPickLine: (index: number, comment: boolean, extend?: boolean) => void;
  threadsByLine: LineThreads;
  renderThread: (thread: PrThread) => ReactNode;
  composerLine: number | null;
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
  const [scrollState, setScrollState] = useState({ top: 0, height: 800 });
  useEffect(() => {
    const el = scrollContainerRef?.current;
    if (!el || lines.length <= VIRTUALIZE_THRESHOLD) return;
    const update = () => setScrollState({ top: el.scrollTop, height: el.clientHeight || 800 });
    update();
    el.addEventListener("scroll", update, { passive: true });
    return () => el.removeEventListener("scroll", update);
  }, [scrollContainerRef, lines.length]);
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
  const lineHighlight = (index: number) => {
    if (activeSearchLine === index) return SEARCH_ACTIVE;
    if (searchMatches?.has(index)) return SEARCH_MATCH;
    if (selectionRange && index >= selectionRange.start && index <= selectionRange.end) return SELECTED_RANGE;
    if (cursor === index) return CURSOR;
    return "";
  };
  const movedTitle = (line: DiffLine) => {
    const other = coloring.moves.get(indexOf.get(line) ?? -1);
    if (other == null) return undefined;
    return line.kind === "del" ? `Moved to line ${other}` : `Moved from line ${other}`;
  };

  function number(line: DiffLine, value: number | null, index: number, withButton: boolean) {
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
              onPickLine(index, true, event.shiftKey);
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
  function pieces(line: DiffLine, index: number, glueLead: boolean) {
    const side = line.kind === "del" ? coloring.base : coloring.target;
    const number = line.kind === "del" ? line.baseLine : line.targetLine;
    let tokens = side && number != null ? side[number - 1] : undefined;
    if (!tokens || tokens.map((token) => token.text).join("") !== line.text) tokens = [{ text: line.text, cls: "" }];
    const marked = markRanges(tokens, coloring.intraline.get(index) ?? []);
    const commentRanges = threadHighlights?.get(index) ?? [];
    let colored: Token[] = marked.map((piece) => ({
      text: piece.text,
      cls: `${piece.cls} ${piece.changed ? CHANGED[line.kind] : ""}`.trim(),
    }));
    if (commentRanges.length > 0) {
      colored = markRanges(colored, commentRanges).map((piece) => ({
        text: piece.text,
        cls: `${piece.cls} ${piece.changed ? "rounded-xs bg-warning/25 underline decoration-warning decoration-2" : ""}`.trim(),
      }));
    }
    const render = (piece: Token, at: number | string) => (
      <span key={at} className={piece.cls}>
        {piece.text}
      </span>
    );
    if (!glueLead) return colored.map(render);
    // The leading spaces (zero width, see hangingIndent) and the first
    // character cannot be split: otherwise a long first word wraps past the
    // spaces and leaves the first row empty.
    const leadLength = leadOf(line.text).length;
    let glue = leadLength + 1;
    const head: Token[] = [];
    const tail: Token[] = [];
    for (const piece of colored) {
      const cut = Math.max(0, Math.min(glue, piece.text.length));
      if (cut > 0) head.push({ ...piece, text: piece.text.slice(0, cut) });
      if (cut < piece.text.length) tail.push({ ...piece, text: piece.text.slice(cut) });
      glue -= cut;
    }
    return [
      <span key="head" className="whitespace-pre">
        {leadLength > 0 ? <span className="text-[0px]">{line.text.slice(0, leadLength)}</span> : null}
        {head.flatMap((piece, at) => {
          // The lead is drawn above at zero width; keep only the first character here.
          const before = head.slice(0, at).reduce((sum, p) => sum + p.text.length, 0);
          const skip = Math.max(0, leadLength - before);
          return skip >= piece.text.length ? [] : [render({ ...piece, text: piece.text.slice(skip) }, `h${at}`)];
        })}
      </span>,
      ...tail.map((piece, at) => render(piece, `t${at}`)),
    ];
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
            style={{ left: `calc(0.25rem + ${step * coloring.guides.unit}ch)` }}
          />
        ))}
      </span>
    );
  }

  function code(line: DiffLine) {
    const indent = wraps ? hangingIndent(line.text) : null;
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
          {line.text ? pieces(line, indexOf.get(line) ?? 0, wraps) : " "}
        </span>
      </>
    );
  }

  function extras(index: number | null) {
    if (index == null) return null;
    const threads = threadsByLine.get(index);
    return (
      <>
        {threads?.map((thread) => (
          <div key={thread.id} className="my-1.5 max-w-3xl pr-3">
            {renderThread(thread)}
          </div>
        ))}
        {composerLine === index ? <div className="my-1.5 max-w-3xl pr-3">{composer}</div> : null}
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

  function half(line: DiffLine | null, side: "left" | "right", emptyLabel?: string) {
    if (!line) {
      return (
        <div className={`min-w-0 ${EMPTY_CELL}`} style={sideStyle(side)} aria-hidden="true">
          {emptyLabel ? (
            <span className="block truncate px-3 font-sans text-2xs leading-[1.45] text-muted-foreground">{emptyLabel}</span>
          ) : null}
        </div>
      );
    }
    const index = indexOf.get(line) ?? 0;
    const value = side === "left" ? line.baseLine : line.targetLine;
    return (
      <div
        data-diff-line={index}
        className={`group/cell flex min-w-0 ${rowBg(line)} ${lineHighlight(index)}`}
        style={sideStyle(side)}
        title={movedTitle(line)}
        onMouseDown={(event) => onPickLine(index, false, event.shiftKey)}
      >
        {number(line, value, index, true)}
        {code(line)}
      </div>
    );
  }

  function splitRow(left: DiffLine | null, right: DiffLine | null, key: number, emptyLabel?: string) {
    const leftIndex = left ? (indexOf.get(left) ?? null) : null;
    const rightIndex = right && right !== left ? (indexOf.get(right) ?? null) : null;
    const hasExtras = [leftIndex, rightIndex].some((i) => i != null && (threadsByLine.has(i) || composerLine === i));
    // An unchanged line is one line on both sides: its threads go on the new side.
    const leftExtras = left && left === right ? null : extras(leftIndex);
    const rightExtras = left && left === right ? extras(leftIndex) : extras(rightIndex);
    return (
      <Fragment key={key}>
        <div className="flex divide-x divide-border">
          {half(left, "left", emptyLabel)}
          {left && left === right ? (
            <div
              data-diff-line-mirror={leftIndex ?? undefined}
              className={`group/cell flex min-w-0 ${leftIndex != null ? lineHighlight(leftIndex) : ""}`}
              style={sideStyle("right")}
              onMouseDown={(event) => leftIndex != null && onPickLine(leftIndex, false, event.shiftKey)}
            >
              {number(left, left.targetLine, leftIndex ?? 0, false)}
              {code(left)}
            </div>
          ) : (
            half(right, "right", emptyLabel)
          )}
        </div>
        {hasExtras ? (
          <div className="flex divide-x divide-border font-sans">
            {/* Padding sits on an inner box: on the flex item it would shift the split line away from the rows'. */}
            <div className={`min-w-0 ${left ? "" : EMPTY_CELL}`} style={sideStyle("left")}>
              <div className="pl-2">{leftExtras}</div>
            </div>
            <div className={`min-w-0 ${right ? "" : EMPTY_CELL}`} style={sideStyle("right")}>
              <div className="pl-2">{rightExtras}</div>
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

  const pinnedRow =
    cursor == null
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
