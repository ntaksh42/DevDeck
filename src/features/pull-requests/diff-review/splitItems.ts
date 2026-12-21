import { pairSplitRows, type DiffLine, type DiffSegment } from "./diffModel";
import { expandSegmentsWithGaps, type ExpandedChunk, type GapExpansionMap } from "./PrDiffGapBar";

export type DisplayItem =
  | { kind: "bar"; chunk: Extract<ExpandedChunk, { kind: "gapBar" | "foldBar" }> }
  | { kind: "unified"; line: DiffLine }
  | { kind: "split"; left: DiffLine | null; right: DiffLine | null; key: number };

/** The rows on screen: folded gaps, and lines as one column or as left / right pairs. */
export function buildDisplayItems(
  segments: DiffSegment[],
  expandedGaps: GapExpansionMap,
  split: boolean,
  indexOf: ReadonlyMap<DiffLine, number>,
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
    pairs.forEach((pair, at) => {
      items.push({ kind: "split", left: pair.left, right: pair.right, key: indexOf.get((pair.left ?? pair.right) as DiffLine) ?? at });
    });
  }
  return items;
}
