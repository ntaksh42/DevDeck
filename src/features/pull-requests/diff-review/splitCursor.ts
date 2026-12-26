import { halfOf, pairSplitRows } from "./splitPairs";
import type { DiffLine } from "./diffModel";
import type { DiffSide } from "./threadPlacement";

type SplitCursor = {
  lines: DiffLine[];
  cursor: number | null;
  side: DiffSide;
  setSide: (side: DiffSide) => void;
};

/**
 * ↑ / ↓ in the split view: the line one row up or down on the same half; where
 * that row has nothing on this half, its other line.
 */
export function splitLineStep({ lines, cursor, side, setSide }: SplitCursor, direction: 1 | -1): number | undefined {
  const line = cursor == null ? undefined : lines[cursor];
  if (!line) return undefined;
  const rows = pairSplitRows(lines);
  const at = rows.findIndex((row) => row.left === line || row.right === line);
  const row = rows[at];
  // With nothing opposite, the half asked for before is kept for the rows after.
  const here = row.left && row.right ? halfOf(line, side) : side;
  setSide(here);
  const next = rows[at + direction];
  return next ? lines.indexOf((next[here] ?? next.left ?? next.right)!) : cursor!;
}
