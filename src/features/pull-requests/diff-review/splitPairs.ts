import type { DiffLine } from "./diffModel";

/** One row of the split view: the old line on the left, the new one on the right. */
export type SplitRow = { left: DiffLine | null; right: DiffLine | null };

/** Two lines at least this alike are shown side by side even when others were added between. */
const MIN_ALIKE = 0.5;
/** Bigger change blocks keep the plain top-to-bottom pairing, which costs nothing. */
const MAX_CELLS = 40_000;
// Each cell compares word occurrences. Long generated lines can still make a
// block expensive under the cell limit.
const MAX_COMPARED_CHARS = 1_000_000;

function sortedWordIds(text: string, ids: Map<string, number>): number[] {
  const words = text.match(/[\p{L}\p{N}_$]+|[^\s\p{L}\p{N}_$]/gu) ?? [];
  return words.map((word) => {
    const known = ids.get(word);
    if (known != null) return known;
    const id = ids.size;
    ids.set(word, id);
    return id;
  }).sort((a, b) => a - b);
}

/** Share of words two lines have in common (Dice), 0 to 1. */
function lineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  // Each token occurrence matches at most once, without allocating a count
  // table for every pair in the block.
  let i = 0;
  let j = 0;
  let shared = 0;
  while (i < a.length && j < b.length) {
    const left = a[i];
    const right = b[j];
    if (left === right) shared += 1;
    if (left <= right) i += 1;
    if (right <= left) j += 1;
  }
  return (2 * shared) / (a.length + b.length);
}

/** Index pairs of alike lines, in order on both sides, with the highest total likeness. */
function alikePairs(removed: DiffLine[], added: DiffLine[]): [number, number][] {
  const n = removed.length;
  const m = added.length;
  if (n === 0 || m === 0 || n * m === 1 || n * m > MAX_CELLS) return [];
  const chars = (lines: DiffLine[]) => lines.reduce((sum, line) => sum + line.text.length, 0);
  if (chars(removed) * m + chars(added) * n > MAX_COMPARED_CHARS) return [];
  const ids = new Map<string, number>();
  const left = removed.map((line) => sortedWordIds(line.text, ids));
  const right = added.map((line) => sortedWordIds(line.text, ids));
  const width = m + 1;
  const gain = new Float64Array(n * m);
  const best = new Float64Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      const alike = lineSimilarity(left[i], right[j]);
      // A lone brace matches any other: it must not outweigh real code.
      const weight = Math.min(left[i].length, right[j].length, 6) / 6;
      gain[i * m + j] = alike >= MIN_ALIKE ? alike * weight : 0;
      best[i * width + j] = Math.max(
        best[(i + 1) * width + j],
        best[i * width + j + 1],
        gain[i * m + j] + best[(i + 1) * width + j + 1],
      );
    }
  }
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    const here = best[i * width + j];
    const matched = gain[i * m + j];
    if (matched > 0 && here === matched + best[(i + 1) * width + j + 1]) pairs.push([i++, j++]);
    else if (here === best[(i + 1) * width + j]) i += 1;
    else j += 1;
  }
  return pairs;
}

function pairRun(removed: DiffLine[], added: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let i = 0;
  let j = 0;
  // Lines without a match still share rows, so a rewritten block stays compact.
  const zipTo = (endI: number, endJ: number) => {
    while (i < endI || j < endJ) rows.push({ left: i < endI ? removed[i++] : null, right: j < endJ ? added[j++] : null });
  };
  for (const [a, b] of alikePairs(removed, added)) {
    zipTo(a, b);
    rows.push({ left: removed[i++], right: added[j++] });
  }
  zipTo(removed.length, added.length);
  return rows;
}

// The view pairs rows on every render; a block's lines never change.
const cache = new WeakMap<DiffLine, { removed: number; added: number; last: DiffLine; rows: SplitRow[] }>();

/**
 * Pairs unified rows for the split view. Unchanged lines sit on both sides. In
 * a run of removed lines followed by added ones, alike lines share a row, so a
 * line added on top does not push every following pair apart; the rest is
 * zipped and whichever side runs longer gets empty cells opposite.
 */
export function pairSplitRows(rows: DiffLine[]): SplitRow[] {
  const result: SplitRow[] = [];
  let index = 0;
  while (index < rows.length) {
    const line = rows[index];
    if (line.kind === "context") {
      result.push({ left: line, right: line });
      index += 1;
      continue;
    }
    const removed: DiffLine[] = [];
    const added: DiffLine[] = [];
    while (index < rows.length && rows[index].kind === "del") removed.push(rows[index++]);
    while (index < rows.length && rows[index].kind === "add") added.push(rows[index++]);
    const last = rows[index - 1];
    let known = cache.get(line);
    if (!known || known.removed !== removed.length || known.added !== added.length || known.last !== last) {
      known = { removed: removed.length, added: added.length, last, rows: pairRun(removed, added) };
      cache.set(line, known);
    }
    for (const row of known.rows) result.push(row);
  }
  return result;
}

/** The half of the split view a line is on; an unchanged line is on both, so `side` decides. */
export function halfOf(line: DiffLine | undefined, side: "left" | "right"): "left" | "right" {
  return line?.kind === "del" ? "left" : line?.kind === "add" ? "right" : side;
}

/** Where N / P land in the change that starts at `start`: its first line on the `side` half, or its start without one. */
export function firstOnSide(lines: DiffLine[], start: number, side: "left" | "right"): number {
  for (let at = start; at < lines.length && lines[at].kind !== "context"; at += 1) if (halfOf(lines[at], side) === side) return at;
  return start;
}

/**
 * The line on the `side` half in the row of `index`, or in the nearest row of
 * the same change when that cell is empty. `index` itself when the change has
 * no line on that half.
 */
export function lineOnSide(lines: DiffLine[], index: number, side: "left" | "right"): number {
  const line = lines[index];
  if (!line || halfOf(line, side) === side) return index;
  let start = index;
  while (start > 0 && lines[start - 1].kind !== "context") start -= 1;
  let end = index + 1;
  while (end < lines.length && lines[end].kind !== "context") end += 1;
  const rows = pairSplitRows(lines.slice(start, end));
  const at = rows.findIndex((row) => row.left === line || row.right === line);
  let found: DiffLine | null = null;
  for (let step = 0; !found && step < rows.length; step += 1) found = rows[at - step]?.[side] ?? rows[at + step]?.[side] ?? null;
  return found ? lines.indexOf(found, start) : index;
}
