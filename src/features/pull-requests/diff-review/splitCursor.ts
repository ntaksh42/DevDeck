import { pairSplitRows, type DiffLine } from "./diffModel";
import type { DiffSide } from "./threadPlacement";

type SplitCursorOptions = {
  split: boolean;
  lines: DiffLine[];
  cursor: number | null;
  side: DiffSide;
  setSide: (side: DiffSide) => void;
  moveCursor: (index: number) => void;
};

/**
 * The arrow keys of the split view, which move by what is on screen: ← / → to
 * the other half of the row, ↑ / ↓ row by row on the same half.
 */
export function splitCursorKeys({ split, lines, cursor, side, setSide, moveCursor }: SplitCursorOptions) {
  if (!split) return {};
  const find = () => {
    const rows = pairSplitRows(lines);
    const line = cursor == null ? undefined : lines[cursor];
    const at = line ? rows.findIndex((row) => row.left === line || row.right === line) : -1;
    return { rows, line, row: rows[at], at };
  };
  return {
    setSide: (to: DiffSide) => {
      setSide(to);
      const { line, row } = find();
      const other = row?.[to];
      if (other && other !== line) moveCursor(lines.indexOf(other));
    },
    /** The line one row up or down; where that row has nothing on this half, its other line. */
    lineStep: (direction: 1 | -1): number | undefined => {
      const { rows, line, row, at } = find();
      if (!row) return undefined;
      // A changed line says which half it is on; an unchanged one is on both.
      const here = row.left === row.right ? side : row.left === line ? "left" : "right";
      // With nothing opposite, the half asked for before is kept for the rows after.
      if (row.left && row.right) setSide(here);
      const next = rows[at + direction];
      return next ? lines.indexOf((next[here] ?? next.left ?? next.right)!) : cursor!;
    },
  };
}
