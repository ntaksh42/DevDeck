import { memo, type ReactNode } from "react";
import type { PrThread } from "@/lib/azdoCommands";
import { ClosedCommentMark } from "./ClosedCommentMark";
import { DiffCaret, DiffCodeText, hangingIndent, indentScale, leadOf } from "./DiffCodeText";
import { oldText, type DiffLine } from "./diffModel";
import { LineEndMarks } from "./LineEndMarks";
import type { DiffColoring } from "./PrDiffFileView";
import { PrDiffGapBar, type GapAction } from "./PrDiffGapBar";
import type { SearchHit, SearchScope } from "./PrDiffSearchBar";
import type { DisplayItem } from "./splitItems";
import { lineCommentSide, threadSide, type DiffSide, type LineThreads, type SideHighlights } from "./threadPlacement";
import type { ClosedComments } from "./useFileThreads";

const NO_RANGES: [number, number][] = [];

const ROW_BG: Record<DiffLine["kind"], string> = {
  context: "",
  add: "diff-tinted bg-diff-add-line",
  del: "diff-tinted bg-diff-del-line",
};
/** A change on one side only: the whole line is what changed. */
const ONE_SIDED_BG: Record<DiffLine["kind"], string> = {
  context: "",
  add: "diff-one-sided bg-diff-add-word",
  del: "diff-one-sided bg-diff-del-word",
};
// The side with no line: hatched, so it never reads as an empty line of code.
const EMPTY_CELL = "bg-[length:8px_8px] bg-[linear-gradient(-45deg,hsl(var(--foreground)/0.2)_12.5%,transparent_12.5%_50%,hsl(var(--foreground)/0.2)_50%_62.5%,transparent_62.5%)]";
const SIGN: Record<DiffLine["kind"], string> = { context: "", add: "+", del: "−" };

/** What every row of a file is drawn from. It keeps its identity while only the cursor moves. */
export type DiffRowShared = {
  lines: DiffLine[];
  indexOf: ReadonlyMap<DiffLine, number>;
  /** Width of a line number. */
  digits: string;
  split: boolean;
  wraps: boolean;
  splitRatio: number;
  coloring: DiffColoring;
  language: string | null;
  /** Lines of a change that only adds or only removes. */
  oneSided: ReadonlySet<number>;
  dimmed?: ReadonlySet<number>;
  searchMatches?: ReadonlyMap<number, SearchHit[]>;
  searchScope: SearchScope;
  threadHighlights?: SideHighlights;
  threadsByLine: LineThreads;
  closed?: ClosedComments;
  renderThread: (thread: PrThread) => ReactNode;
  composerLine: number | null;
  /** What the open comment box is about; its selected columns stay marked while typing. */
  composing?: { startIndex: number; endIndex: number; startOffset?: number; endOffset?: number; side?: DiffSide } | null;
  onPickLine: (index: number, comment: boolean, extend?: boolean, side?: DiffSide) => void;
  onGapAction: (id: number, totalRows: number, action: GapAction) => void;
  onCallers: (name: string) => void;
};

/** Lines selected upwards start below their end. */
function downwards(range: NonNullable<DiffRowShared["composing"]>) {
  if (range.startIndex <= range.endIndex) return range;
  return { ...range, startIndex: range.endIndex, endIndex: range.startIndex, startOffset: range.endOffset, endOffset: range.startOffset };
}

/**
 * One row of the diff. Memoized: moving the cursor redraws only the rows it
 * leaves and enters, so everything about the cursor comes in as this row's own
 * props, never through `shared`.
 */
export const DiffRow = memo(function DiffRow({ item, shared, cursor, leftMark, rightMark, leftCaret, rightCaret, activeHit, composer }: {
  item: DisplayItem;
  shared: DiffRowShared;
  /** The cursor's line when it is on this row. */
  cursor: number | null;
  /** Classes of the cursor or selection on the left (or only) and right half. */
  leftMark: string;
  rightMark: string;
  /** 0-based column of the caret on the left (or only) and right half, when on this row. */
  leftCaret: number | null;
  rightCaret: number | null;
  activeHit: SearchHit | null;
  /** The comment box, on the row it is open under. */
  composer: ReactNode;
}): ReactNode {
  const { lines, indexOf, digits, split, wraps, splitRatio, coloring, oneSided, dimmed, searchMatches, searchScope, threadHighlights,
    threadsByLine, closed, renderThread, composerLine, onPickLine, onCallers } = shared;
  const composing = shared.composing ? downwards(shared.composing) : null;
  const composerSide = composing
    ? lineCommentSide(lines.slice(composing.startIndex, composing.endIndex + 1), composing.side ?? "right")
    : "right";
  const gutter = { width: digits };
  const buttonGutter = { width: `calc(${digits} + 1rem)` };
  const codeClass = `diff-code pr-3 [tab-size:4] ${wraps ? "min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]" : split ? "inline-block min-w-full whitespace-pre [transform:translateX(calc(-1*var(--diff-x,0px)))]" : "min-w-0 flex-1 whitespace-pre"}`;

  /** The columns of line `index` that the open comment box was started on. */
  function composingRange(index: number, mirror: boolean): [number, number][] {
    if (composing?.startOffset == null || composing.endOffset == null) return [];
    const { startIndex, endIndex, startOffset, endOffset } = composing;
    const kind = lines[index].kind;
    // Same rule as the anchor: a selection of removed lines only is on the old file, whichever view.
    const left = composerSide === "left";
    if (index < startIndex || index > endIndex || kind === (left ? "add" : "del")) return [];
    if (split && kind === "context" && mirror === left) return [];
    const all = (split && !mirror ? oldText(lines[index]) : lines[index].text).length;
    // Same again: an end on the other side has no column here, so whole lines are meant.
    if ([startIndex, endIndex].some((end) => lines[end].kind === (left ? "add" : "del"))) return [[0, all]];
    return [[index === startIndex ? startOffset - 1 : 0, index === endIndex ? endOffset - 1 : all]];
  }
  const rowBg = (line: DiffLine) => {
    const index = indexOf.get(line) ?? -1;
    return `${(oneSided.has(index) ? ONE_SIDED_BG : ROW_BG)[line.kind]} ${dimmed?.has(index) ? "opacity-40" : ""}`;
  };

  function number(line: DiffLine, value: number | null, index: number, withButton: boolean, half?: DiffSide) {
    return (
      <span
        style={withButton || split ? buttonGutter : gutter}
        className={`relative shrink-0 select-none bg-card pr-1.5 text-right tabular-nums text-diff-number`}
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
  function pieces(line: DiffLine, index: number, mirror: boolean, text: string, indentWidth?: string, caret: number | null = null) {
    const old = line.kind === "del" || text !== line.text;
    const tokens = old ? coloring.base : coloring.target;
    const number = old ? line.baseLine : line.targetLine;
    const sides: DiffSide[] = split && line.kind === "context" ? [mirror ? "right" : "left"] : ["left", "right"];
    // An unchanged line shows on both halves of the split view; mark only the searched one.
    const unsearched = split && line.kind === "context" && searchScope === (mirror ? "before" : "after");
    const comments = sides.flatMap((half) => threadHighlights?.[half].get(index) ?? []);
    const selected = composingRange(index, mirror);
    const found = unsearched ? undefined : searchMatches?.get(index);
    // Hits were found in the new text; the old one may only be indented differently.
    const shift = text.trim() === line.text.trim() ? leadOf(text).length - leadOf(line.text).length : null;
    const moved = (hit: SearchHit) => ({ ...hit, start: hit.start + (shift ?? 0), end: hit.end + (shift ?? 0) });
    const hits = text === line.text ? found : shift == null ? undefined
      : found?.map(moved).filter((hit) => hit.start >= 0 && hit.end <= text.length);
    const active = hits === found ? activeHit : hits?.find((hit) => activeHit?.line === index && hit.start === moved(activeHit).start);
    return (
      <DiffCodeText
        line={text === line.text ? line : { ...line, text }}
        tokens={number != null ? tokens?.[number - 1] : undefined}
        intraline={coloring.intraline.get(index)}
        commentRanges={comments.length ? comments : NO_RANGES}
        selected={selected.length ? selected : NO_RANGES}
        hits={hits}
        activeHit={active}
        glueLead={wraps}
        indentWidth={indentWidth}
        caret={caret}
        onCallers={onCallers}
      />
    );
  }

  function code(line: DiffLine, mirror = false, caret: number | null = null) {
    // The left half shows the old file, also where only ignored whitespace differs.
    const text = split && !mirror ? oldText(line) : line.text;
    const indent = wraps ? hangingIndent(text, indentScale(coloring.indentUnit)) : null;
    const index = indexOf.get(line) ?? 0;
    const cell = (
      <span
        data-diff-code-line={index}
        className={`relative ${codeClass}`}
        style={indent ? { paddingLeft: indent.paddingLeft, textIndent: indent.textIndent } : undefined}
      >
        {text ? pieces(line, index, mirror, text, indent?.first, caret) : caret != null ? <><DiffCaret atStart />{" "}</> : " "}
        <LineEndMarks line={line} />
        <ClosedCommentMark closed={closed} index={index} half={split && line.kind === "context" ? (mirror ? "right" : "left") : null} />
      </span>
    );
    return (
      <>
        <span aria-hidden="true" className="w-4 shrink-0 select-none bg-card text-center text-foreground/70">
          {SIGN[line.kind]}
        </span>
        {/* Clipped, not scrollable: only SplitScroller moves the code, both halves at once. */}
        {split && !wraps ? <span data-diff-clip className="block min-w-0 flex-1 overflow-x-clip">{cell}</span> : cell}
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
      <>
        <div
          data-diff-line={index}
          data-diff-cursor={cursor === index ? "true" : undefined}
          className={`group/cell flex ${rowBg(line)} ${leftMark}`}
          onMouseDown={(event) => onPickLine(index, false, event.shiftKey)}
        >
          {number(line, line.baseLine, index, false)}
          {number(line, line.targetLine, index, true)}
          {code(line, false, leftCaret)}
        </div>
        {threadsByLine.has(index) || composerLine === index ? (
          <div className="font-sans" style={{ paddingLeft: `calc(${digits} * 2 + 2.5rem)` }}>
            {below}
          </div>
        ) : null}
      </>
    );
  }

  const sideStyle = (side: "left" | "right") => ({ flex: `${side === "left" ? splitRatio : 1 - splitRatio} 1 0%` });

  function half(line: DiffLine | null, at: DiffSide) {
    if (!line) {
      return (
        <div className="flex min-w-0" style={sideStyle(at)} aria-hidden="true">
          <span className="shrink-0 bg-card" style={{ width: `calc(${digits} + 2rem)` }} />
          <span className={`flex-1 ${EMPTY_CELL}`} />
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
        className={`group/cell flex min-w-0 ${rowBg(line)} ${at === "left" ? leftMark : rightMark}`}
        style={sideStyle(at)}
        onMouseDown={(event) => onPickLine(index, false, event.shiftKey, at)}
      >
        {number(line, value, index, true, at)}
        {code(line, false, at === "left" ? leftCaret : rightCaret)}
      </div>
    );
  }

  function splitRow(left: DiffLine | null, right: DiffLine | null) {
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
      <>
        <div className="flex divide-x divide-border">
          {half(left, "left")}
          {left && left === right ? (
            <div
              data-diff-line-mirror={leftIndex ?? undefined}
              data-diff-side="right"
              data-diff-cursor={leftIndex != null && cursor === leftIndex ? "true" : undefined}
              className={`group/cell flex min-w-0 ${rightMark}`}
              style={sideStyle("right")}
              onMouseDown={(event) => leftIndex != null && onPickLine(leftIndex, false, event.shiftKey, "right")}
            >
              {number(left, left.targetLine, leftIndex ?? 0, true, "right")}
              {code(left, true, rightCaret)}
            </div>
          ) : (
            half(right, "right")
          )}
        </div>
        {hasExtras ? (
          <div data-diff-extras className="flex divide-x divide-border font-sans">
            {/* Padding sits on an inner box: on the flex item it would shift the split line away from the rows'. */}
            <div className={`min-w-0 ${leftFill}`} style={sideStyle("left")}>
              <div className="pl-2">{leftExtras}</div>
            </div>
            <div className={`min-w-0 ${rightFill}`} style={sideStyle("right")}>
              <div className="pl-2">{rightExtras}</div>
            </div>
          </div>
        ) : null}
      </>
    );
  }

  if (item.kind === "unified") return unifiedRow(item.line);
  if (item.kind === "split") return splitRow(item.left, item.right);
  return <PrDiffGapBar chunk={item.chunk} lines={lines} indexOf={indexOf} language={shared.language} onGapAction={shared.onGapAction} />;
});
