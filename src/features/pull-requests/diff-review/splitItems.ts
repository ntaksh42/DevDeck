import type { ElsewhereLine } from "./crossFile";
import { pairSplitRows, type DiffLine, type DiffSegment } from "./diffModel";
import { expandSegmentsWithGaps, type ExpandedChunk, type GapExpansionMap } from "./PrDiffGapBar";
import type { DiffSide } from "./threadPlacement";

/** What the empty half beside added or removed lines says, and where moved ones went. */
export type EmptyRun = {
  text: string;
  /** The first moved line's other side; `path` is null within the same file. */
  moved?: { path: string | null; index: number; side: DiffSide };
};

export type DisplayItem =
  | { kind: "bar"; chunk: Extract<ExpandedChunk, { kind: "gapBar" | "foldBar" }> }
  | { kind: "unified"; line: DiffLine }
  | { kind: "split"; left: DiffLine | null; right: DiffLine | null; key: number; empty?: EmptyRun };

export type MoveMarks = {
  lines: DiffLine[];
  /** Lines moved within the file: index → line number on the other side. */
  moves: ReadonlyMap<number, number>;
  elsewhere?: ReadonlyMap<number, ElsewhereLine>;
};

const counted = (count: number) => `${count} ${count === 1 ? "line" : "lines"}`;

/** Names a run of lines (indexes) that is on one side only, with moved lines counted apart. */
export function describeRun(run: number[], kind: "add" | "del", { lines, moves, elsewhere }: MoveMarks): EmptyRun {
  const verb = kind === "add" ? "added" : "removed";
  const places = new Set<string | null>();
  let first: number | null = null;
  let moved = 0;
  for (const index of run) {
    const other = elsewhere?.get(index);
    if (!other && !moves.has(index)) continue;
    places.add(other?.to.path ?? null);
    first ??= index;
    moved += 1;
  }
  const arrow = (text: string) => (kind === "add" ? `${text} →` : `← ${text}`);
  if (first == null) return { text: arrow(`${counted(run.length)} ${verb}`) };

  const [place] = places;
  const where = places.size > 1 ? `${places.size} places` : place == null ? "elsewhere in this file" : place.split("/").pop();
  const rest = run.length - moved;
  const direction = place == null && places.size === 1 ? "moved" : kind === "add" ? "moved from" : "moved to";
  const text = `${counted(moved)} ${direction} ${where}${rest > 0 ? ` · ${rest} ${verb}` : ""}`;

  const side: DiffSide = kind === "add" ? "left" : "right";
  const other = elsewhere?.get(first);
  const index = other
    ? other.to.index
    : lines.findIndex((line) => line.kind !== kind && (side === "left" ? line.baseLine : line.targetLine) === moves.get(first));
  return { text: arrow(text), moved: index < 0 ? undefined : { path: other?.to.path ?? null, index, side } };
}

/** The rows on screen: folded gaps, and lines as one column or as left / right pairs. */
export function buildDisplayItems(
  segments: DiffSegment[],
  expandedGaps: GapExpansionMap,
  split: boolean,
  indexOf: ReadonlyMap<DiffLine, number>,
  marks: MoveMarks,
): DisplayItem[] {
  const items: DisplayItem[] = [];
  for (const chunk of expandSegmentsWithGaps(segments, expandedGaps)) {
    if (chunk.kind !== "rows") {
      items.push({ kind: "bar", chunk });
      continue;
    }
    if (!split) {
      for (const line of chunk.rows) items.push({ kind: "unified", line });
      continue;
    }
    const pairs = pairSplitRows(chunk.rows);
    /** Indexes of the lines from here on that have nothing on `side`. */
    const runFrom = (from: number, side: DiffSide) => {
      const run: number[] = [];
      for (let at = from; at < pairs.length && !pairs[at][side]; at += 1) {
        const line = pairs[at][side === "left" ? "right" : "left"];
        if (line) run.push(indexOf.get(line) ?? -1);
      }
      return run;
    };
    pairs.forEach((pair, at) => {
      const previous = pairs[at - 1];
      let empty: EmptyRun | undefined;
      if (!pair.left && (at === 0 || previous.left)) empty = describeRun(runFrom(at, "left"), "add", marks);
      else if (!pair.right && (at === 0 || previous.right)) empty = describeRun(runFrom(at, "right"), "del", marks);
      items.push({ kind: "split", left: pair.left, right: pair.right, key: indexOf.get((pair.left ?? pair.right) as DiffLine) ?? at, empty });
    });
  }
  return items;
}
