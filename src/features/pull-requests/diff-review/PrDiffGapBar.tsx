import { enclosingDeclaration, type DiffLine, type DiffSegment } from "./diffModel";

export const GAP_EXPAND_STEP = 20;

export type GapAction = "head" | "tail" | "all" | "fold";
/** Indexes of the unchanged lines opened by hand. Kept by line, so a comment that splits a gap folds nothing back. */
export type RevealedLines = ReadonlySet<number>;

/** How many lines are open at the top and at the bottom of a gap. */
function openEnds(id: number, total: number, revealed: RevealedLines): { head: number; tail: number } {
  let head = 0;
  while (head < total && revealed.has(id + head)) head += 1;
  let tail = 0;
  while (tail < total - head && revealed.has(id + total - 1 - tail)) tail += 1;
  return { head, tail };
}

/** Pure state transition for expanding (+20 head/tail or all) or re-folding a gap. */
export function stepGapExpansion(
  current: RevealedLines,
  id: number,
  totalRows: number,
  action: GapAction,
  step = GAP_EXPAND_STEP,
): Set<number> {
  const next = new Set(current);
  const { head, tail } = openEnds(id, totalRows, current);
  const from = action === "tail" && totalRows > step ? Math.max(head, totalRows - tail - step) : 0;
  const to = action === "head" && totalRows > step ? Math.min(totalRows, head + step) : totalRows;
  for (let at = from; at < to; at += 1) {
    if (action === "fold") next.delete(id + at);
    else next.add(id + at);
  }
  return next;
}

/** Where the cursor goes when the lines it may be on are folded: the line next to them. */
export function cursorAfterGapAction(cursor: number | null, id: number, totalRows: number, action: GapAction): number | null {
  if (action !== "fold" || cursor == null || cursor < id || cursor >= id + totalRows) return cursor;
  return id > 0 ? id - 1 : totalRows;
}

export type ExpandedChunk =
  | { kind: "rows"; rows: DiffLine[] }
  | { kind: "foldBar"; id: number; totalRows: number }
  | {
      kind: "gapBar";
      id: number;
      hiddenRows: DiffLine[];
      totalRows: number;
      partial: boolean;
      canHead: boolean;
      canTail: boolean;
    };

/** Splits folded segments according to the lines opened in each gap. */
export function expandSegmentsWithGaps(
  segments: DiffSegment[],
  revealed: RevealedLines,
  step = GAP_EXPAND_STEP,
): ExpandedChunk[] {
  const out: ExpandedChunk[] = [];
  segments.forEach((segment, idx) => {
    if (segment.kind === "rows") {
      out.push({ kind: "rows", rows: segment.rows });
      return;
    }
    const total = segment.rows.length;
    const { head, tail } = openEnds(segment.id, total, revealed);
    const isFirst = idx === 0;
    const isLast = idx === segments.length - 1;
    if (head === total) {
      out.push({ kind: "foldBar", id: segment.id, totalRows: total });
      out.push({ kind: "rows", rows: segment.rows });
      return;
    }
    const remaining = total - head - tail;
    if (head > 0) out.push({ kind: "rows", rows: segment.rows.slice(0, head) });
    if (remaining > 0) {
      out.push({
        kind: "gapBar",
        id: segment.id,
        hiddenRows: segment.rows.slice(head, total - tail),
        totalRows: total,
        partial: head > 0 || tail > 0,
        canHead: !isFirst && remaining > step,
        canTail: !isLast && remaining > step,
      });
    }
    if (tail > 0) out.push({ kind: "rows", rows: segment.rows.slice(total - tail) });
  });
  return out;
}

/** Finds the closest unexpanded gap to `cursor` and which edge faces `cursor`. */
export function nearestGapToExpand(
  lines: DiffLine[],
  segments: DiffSegment[],
  revealed: RevealedLines,
  cursor: number | null,
): { id: number; totalRows: number; action: "head" | "tail" | "all" } | null {
  const indexOf = new Map<DiffLine, number>();
  lines.forEach((line, idx) => indexOf.set(line, idx));
  const at = cursor ?? 0;
  let best: { id: number; totalRows: number; action: "head" | "tail" | "all"; dist: number } | null = null;
  for (let segIdx = 0; segIdx < segments.length; segIdx += 1) {
    const seg = segments[segIdx];
    if (seg.kind !== "gap") continue;
    const { head, tail } = openEnds(seg.id, seg.rows.length, revealed);
    const hidden = seg.rows.slice(head, seg.rows.length - tail);
    if (hidden.length === 0) continue;
    const start = indexOf.get(hidden[0]) ?? 0;
    const end = indexOf.get(hidden[hidden.length - 1]) ?? start;
    const isFirst = segIdx === 0;
    const isLast = segIdx === segments.length - 1;
    let dist: number;
    let action: "head" | "tail" | "all";
    if (hidden.length <= GAP_EXPAND_STEP) {
      dist = at < start ? start - at : at > end ? at - end : 0;
      action = "all";
    } else if (at <= start) {
      dist = start - at;
      action = isFirst ? "tail" : "head";
    } else {
      dist = at - end;
      action = isLast ? "head" : "tail";
    }
    if (!best || dist < best.dist) best = { id: seg.id, totalRows: seg.rows.length, action, dist };
  }
  return best ? { id: best.id, totalRows: best.totalRows, action: best.action } : null;
}

/** Finds the closest partially or fully expanded gap to `cursor` so Shift+E can re-fold it. */
export function nearestExpandedGapToFold(
  lines: DiffLine[],
  segments: DiffSegment[],
  revealed: RevealedLines,
  cursor: number | null,
): { id: number; totalRows: number; action: "fold" } | null {
  if (revealed.size === 0) return null;
  const indexOf = new Map<DiffLine, number>();
  lines.forEach((line, idx) => indexOf.set(line, idx));
  const at = cursor ?? 0;
  let best: { id: number; totalRows: number; dist: number } | null = null;
  for (const seg of segments) {
    if (seg.kind !== "gap") continue;
    const { head, tail } = openEnds(seg.id, seg.rows.length, revealed);
    if (head + tail === 0) continue;
    const start = indexOf.get(seg.rows[0]) ?? 0;
    const end = indexOf.get(seg.rows[seg.rows.length - 1]) ?? start;
    const dist = at < start ? start - at : at > end ? at - end : 0;
    if (!best || dist < best.dist) best = { id: seg.id, totalRows: seg.rows.length, dist };
  }
  return best ? { id: best.id, totalRows: best.totalRows, action: "fold" } : null;
}

export function PrDiffGapBar({
  chunk,
  lines,
  indexOf,
  language,
  onGapAction,
}: {
  chunk: Extract<ExpandedChunk, { kind: "gapBar" | "foldBar" }>;
  lines: DiffLine[];
  indexOf: ReadonlyMap<DiffLine, number>;
  language: string | null;
  onGapAction: (id: number, totalRows: number, action: GapAction) => void;
}) {
  if (chunk.kind === "foldBar") {
    return (
      <div className="sticky left-0 flex h-5 w-[100cqw] max-w-[100cqw] max-w-full items-center gap-2 border-y border-border/60 bg-muted/40 px-3 font-sans text-2xs text-muted-foreground">
        <button
          type="button"
          onClick={() => onGapAction(chunk.id, chunk.totalRows, "fold")}
          className="text-link hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
          title="Fold these unchanged lines back (Shift+E)"
        >
          ▴ Fold {chunk.totalRows} unchanged {chunk.totalRows === 1 ? "line" : "lines"}
        </button>
      </div>
    );
  }

  const count = chunk.hiddenRows.length;
  const last = indexOf.get(chunk.hiddenRows[count - 1]) ?? 0;
  const scope = enclosingDeclaration(lines, last, language);
  const stepChip =
    "rounded border border-info/30 bg-background/70 px-1.5 py-0.5 font-mono text-2xs text-link hover:bg-info/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";

  return (
    <div className="sticky left-0 flex h-6 w-full items-center gap-1.5 border-y border-info/20 bg-info/10 px-3 font-sans text-xs">
      {chunk.canHead ? (
        <button
          type="button"
          aria-label={`Expand ${GAP_EXPAND_STEP} lines down`}
          title={`Reveal ${GAP_EXPAND_STEP} lines below the upper change (E)`}
          className={stepChip}
          onClick={() => onGapAction(chunk.id, chunk.totalRows, "head")}
        >
          ↓ +{GAP_EXPAND_STEP}
        </button>
      ) : null}
      {chunk.canTail ? (
        <button
          type="button"
          aria-label={`Expand ${GAP_EXPAND_STEP} lines up`}
          title={`Reveal ${GAP_EXPAND_STEP} lines above the lower change (E)`}
          className={stepChip}
          onClick={() => onGapAction(chunk.id, chunk.totalRows, "tail")}
        >
          ↑ +{GAP_EXPAND_STEP}
        </button>
      ) : null}
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-link hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        onClick={() => onGapAction(chunk.id, chunk.totalRows, "all")}
      >
        <span aria-hidden="true" className="font-mono text-muted-foreground">⋯</span>
        <span className="shrink-0">
          Show {count} unchanged {count === 1 ? "line" : "lines"}
        </span>
        {scope ? <span className="min-w-0 truncate font-code text-muted-foreground">· {scope}</span> : null}
      </button>
      {chunk.partial ? (
        <button
          type="button"
          aria-label={`Fold expanded lines`}
          title="Collapse revealed unchanged lines (Shift+E)"
          className={stepChip}
          onClick={() => onGapAction(chunk.id, chunk.totalRows, "fold")}
        >
          ▴ Fold
        </button>
      ) : null}
    </div>
  );
}
