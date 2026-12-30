import type { PrChangedFile } from "@/lib/azdoCommands";
import { buildSegments, type DiffLine, type DiffSegment } from "./diffModel";
import { zoomOf } from "./diffWindow";
import { fileIndex, stepIndex } from "./fileTree";
import { viewTop } from "./pageDiff";
import type { RevealedLines } from "./PrDiffGapBar";
import { pairSplitRows } from "./splitPairs";
import type { DiffSide } from "./threadPlacement";
import { fileSection, type PendingDiffJump } from "./useDiffPosition";

/** Whether every line from `from` to the end of the file (or its start) is folded away. */
function hiddenToEdge(segments: DiffSegment[], revealed: RevealedLines, from: number, direction: 1 | -1): boolean {
  const gap = segments[direction === 1 ? segments.length - 1 : 0];
  if (gap?.kind !== "gap" || from < gap.id || from >= gap.id + gap.rows.length) return false;
  const last = direction === 1 ? gap.id + gap.rows.length - 1 : gap.id;
  for (let at = from; direction === 1 ? at <= last : at >= last; at += direction) if (revealed.has(at)) return false;
  return true;
}

/** The first line of a file that is not folded away, or with `direction` -1 the last one. In the split view the one on `side`. */
export function edgeLine(lines: DiffLine[], segments: DiffSegment[], revealed: RevealedLines, direction: 1 | -1, side: DiffSide | null): number | null {
  const hidden = new Set<DiffLine>();
  for (const segment of segments) if (segment.kind === "gap") segment.rows.forEach((row, at) => { if (!revealed.has(segment.id + at)) hidden.add(row); });
  const shown = lines.filter((line) => !hidden.has(line));
  const rows = side ? pairSplitRows(shown).map((row) => (row[side] ?? row.left ?? row.right)!) : shown;
  return rows.length ? lines.indexOf(rows[direction === 1 ? 0 : rows.length - 1]) : null;
}

/**
 * Where an arrow key goes when the cursor has been scrolled out of view: down to the first line
 * in view, up to the last one, or the nearest line that way when only comments are in view.
 * Null while the cursor is in view, also under the bar at the top: up would go from there to
 * the last line in view, and down would pass over a line. With `clear` it has to be below the bar.
 */
export function lineFromView(pane: HTMLElement, path: string | undefined, direction: 1 | -1, side: DiffSide | null, clear = false): { path: string | null; line: number } | null {
  const view = pane.getBoundingClientRect();
  if (view.height === 0) return null;
  const top = viewTop(pane);
  const cursors = [...(fileSection(pane, path) ?? pane).querySelectorAll("[data-diff-cursor]")].map((row) => row.getBoundingClientRect());
  if (cursors.some((row) => row.bottom > (clear ? top : view.top) && row.top < view.bottom)) return null;
  // In the split view the sideways scroll bar lies over the last lines; the rows keep clear of it when they scroll into view.
  const coveredBelow = (row: HTMLElement, bottom: number) =>
    bottom < view.bottom - 100 ? 0 : (parseFloat(getComputedStyle(row).scrollMarginBottom) || 0) * zoomOf(pane);
  let found: { row: HTMLElement; top: number } | null = null;
  for (const row of pane.querySelectorAll<HTMLElement>("[data-diff-line]")) {
    const box = row.getBoundingClientRect();
    if (direction === 1 ? box.top < top - 1 : box.bottom > view.bottom + 1 - coveredBelow(row, box.bottom)) continue;
    const further = found ? (box.top - found.top) * direction : -Infinity;
    // The two halves of a row of the split view are at the same height.
    const sameRow = found != null && Math.abs(further) < 1;
    if (sameRow ? row.dataset.diffSide === side : direction === 1 ? further < 0 : !found || further < 0) found = { row, top: box.top };
  }
  if (!found) return null;
  return { path: found.row.closest<HTMLElement>("[data-diff-section]")?.dataset.diffSection ?? null, line: Number(found.row.dataset.diffLine) };
}

/** The open file above or below on the page that shows all files. Folded ones are passed over. */
function neighbour(pane: HTMLElement, files: PrChangedFile[], file: PrChangedFile | null, direction: 1 | -1): string | null {
  for (let at = stepIndex(fileIndex(files, file), direction); at >= 0 && at < files.length; at += direction) {
    const heading = fileSection(pane, files[at].path)?.querySelector("button[aria-expanded]");
    if (heading?.getAttribute("aria-expanded") === "true") return files[at].path;
  }
  return null;
}

export type ArrowStep = {
  pane: HTMLElement | null;
  /** All files are on one page. */
  onePage: boolean;
  files: PrChangedFile[];
  file: PrChangedFile | null;
  /** The lines of `file` as drawn; none for a picture or rendered Markdown. */
  lines: DiffLine[];
  segments: DiffSegment[];
  gapsAt: (path: string) => RevealedLines;
  cursor: number | null;
  /** The half in use in the split view; null in one column. */
  side: DiffSide | null;
  /** The file is still loading, or a jump waits for its file. */
  waiting: boolean;
  /** A comment is being written: leaving its file would close it. */
  writing: boolean;
  stepLine: (line: number) => void;
  jumpTo: (jump: PendingDiffJump) => void;
};

/**
 * ↑ / ↓ where the next line is not simply the one after the cursor: the cursor is out of view, or
 * the file ends and another one follows. False when the key is to go to `next` as usual.
 */
export function arrowStep(options: ArrowStep, direction: 1 | -1, next: number): boolean {
  const { pane, onePage, files, file, lines, segments, gapsAt, cursor, side, waiting, writing, stepLine, jumpTo } = options;
  if (!pane) return false;
  const revealed = file ? gapsAt(file.path) : new Set<number>();
  // A picture, rendered Markdown or a renamed file has no line to be on: the keys go past it.
  const noLines = onePage && !waiting && edgeLine(lines, segments, revealed, 1, null) == null;
  const seen = noLines ? null : lineFromView(pane, file?.path, direction, side);
  if (seen) {
    if (!seen.path || seen.path === file?.path) stepLine(seen.line);
    else if (!writing) jumpTo({ kind: "line", path: seen.path, line: seen.line, align: "nearest", ...(side ? { side } : {}) });
    return true;
  }
  if (waiting) return onePage;
  if (!onePage || writing || !(noLines || next === cursor || hiddenToEdge(segments, revealed, next, direction))) return false;
  const path = neighbour(pane, files, file, direction);
  if (!path) return false;
  jumpTo({
    kind: "find", path, align: "nearest", ...(side ? { side } : {}),
    find: (there, threads) => edgeLine(there, buildSegments(there, { keep: new Set(threads.keys()) }), gapsAt(path), direction, side),
  });
  return true;
}
