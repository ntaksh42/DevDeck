import { diffLines, diffWordsWithSpace } from "diff";

export type DiffLineKind = "context" | "add" | "del";

export type DiffLine = {
  kind: DiffLineKind;
  /** 1-based line in the base (old) file; null for an added line. */
  baseLine: number | null;
  /** 1-based line in the target (new) file; null for a removed line. */
  targetLine: number | null;
  text: string;
};

/** A run of rows shown, or a run of unchanged rows folded away. */
export type DiffSegment =
  | { kind: "rows"; rows: DiffLine[] }
  | { kind: "gap"; id: number; rows: DiffLine[] };

export type DiffStats = { added: number; removed: number };

/**
 * Collapses CRLF and lone CR line endings to LF, so a file whose line endings
 * changed does not show every line as changed.
 */
function normalizeNewlines(value: string): string {
  return value.replace(/\r\n?/g, "\n");
}

function splitLines(value: string): string[] {
  if (value === "") return [];
  const lines = value.split("\n");
  // A trailing newline leaves an empty element that is not a real line.
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** True when the two sides differ only in their line endings. */
export function isLineEndingOnlyChange(base: string | null, target: string | null): boolean {
  if (base == null || target == null || base === target) return false;
  return normalizeNewlines(base) === normalizeNewlines(target);
}

/** Line-by-line diff of two file versions; a missing side counts as empty. */
export function buildDiffLines(
  base: string | null,
  target: string | null,
  options: { ignoreWhitespace?: boolean } = {},
): DiffLine[] {
  const out: DiffLine[] = [];
  let baseLine = 1;
  let targetLine = 1;
  const parts = diffLines(normalizeNewlines(base ?? ""), normalizeNewlines(target ?? ""), {
    ignoreWhitespace: options.ignoreWhitespace ?? false,
  });
  for (const part of parts) {
    for (const text of splitLines(part.value)) {
      if (part.added) {
        out.push({ kind: "add", baseLine: null, targetLine: targetLine++, text });
      } else if (part.removed) {
        out.push({ kind: "del", baseLine: baseLine++, targetLine: null, text });
      } else {
        out.push({ kind: "context", baseLine: baseLine++, targetLine: targetLine++, text });
      }
    }
  }
  return out;
}

export function diffStats(lines: DiffLine[]): DiffStats {
  let added = 0;
  let removed = 0;
  for (const line of lines) {
    if (line.kind === "add") added += 1;
    else if (line.kind === "del") removed += 1;
  }
  return { added, removed };
}

/**
 * Splits the lines into what is shown and what is folded: changed lines plus
 * `context` unchanged lines around them stay visible, as do the `keep`
 * indexes (lines that carry a comment). Runs of more than `minGap` hidden
 * lines fold into a gap the reader can expand; shorter runs are just shown.
 */
export function buildSegments(
  lines: DiffLine[],
  options: { context?: number; keep?: ReadonlySet<number>; minGap?: number } = {},
): DiffSegment[] {
  const context = options.context ?? 3;
  const minGap = options.minGap ?? 4;
  const visible = new Array<boolean>(lines.length).fill(false);
  lines.forEach((line, index) => {
    if (line.kind === "context" && !options.keep?.has(index)) return;
    const from = Math.max(0, index - context);
    const to = Math.min(lines.length - 1, index + context);
    for (let i = from; i <= to; i += 1) visible[i] = true;
  });

  const segments: DiffSegment[] = [];
  let gapId = 0;
  let index = 0;
  while (index < lines.length) {
    const shown = visible[index];
    let end = index;
    while (end < lines.length && visible[end] === shown) end += 1;
    const rows = lines.slice(index, end);
    const previous = segments[segments.length - 1];
    if (shown || rows.length < minGap) {
      if (previous?.kind === "rows") previous.rows.push(...rows);
      else segments.push({ kind: "rows", rows });
    } else {
      segments.push({ kind: "gap", id: gapId++, rows });
    }
    index = end;
  }
  return segments;
}

/** Indexes (into `lines`) where each run of changed lines starts. */
export function changeStarts(lines: DiffLine[]): number[] {
  const starts: number[] = [];
  lines.forEach((line, index) => {
    if (line.kind === "context") return;
    if (index === 0 || lines[index - 1].kind === "context") starts.push(index);
  });
  return starts;
}

/** One row of the split view: the old line on the left, the new one on the right. */
export type SplitRow = { left: DiffLine | null; right: DiffLine | null };

/**
 * Pairs unified rows for the split view. Unchanged lines sit on both sides;
 * a run of removed lines followed by added lines is zipped side by side, and
 * whichever side runs longer gets empty cells opposite.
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
    for (let i = 0; i < Math.max(removed.length, added.length); i += 1) {
      result.push({ left: removed[i] ?? null, right: added[i] ?? null });
    }
  }
  return result;
}

/** Below this share of unchanged characters a pair is a rewrite: no in-line marks. */
const MIN_SHARED = 0.5;

/**
 * Character ranges that actually changed inside each removed / added line
 * that pairs with one on the other side (as the split view pairs them), keyed
 * by index into `lines`. Words are compared, so a renamed identifier lights up
 * whole rather than letter by letter.
 */
export function intralineChanges(lines: DiffLine[]): Map<number, [number, number][]> {
  const result = new Map<number, [number, number][]>();
  const indexOf = new Map<DiffLine, number>();
  lines.forEach((line, index) => indexOf.set(line, index));
  for (const { left, right } of pairSplitRows(lines)) {
    if (!left || !right || left === right) continue;
    const parts = diffWordsWithSpace(left.text, right.text);
    const shared = parts.filter((part) => !part.added && !part.removed).reduce((sum, part) => sum + part.value.trim().length, 0);
    // Measured against the shorter line, so a line that only grew still gets marks.
    const shorter = Math.min(left.text.trim().length, right.text.trim().length);
    if (shorter === 0 || shared / shorter < MIN_SHARED) continue;
    const oldRanges: [number, number][] = [];
    const newRanges: [number, number][] = [];
    let oldAt = 0;
    let newAt = 0;
    for (const part of parts) {
      const length = part.value.length;
      if (part.removed) {
        oldRanges.push([oldAt, oldAt + length]);
        oldAt += length;
      } else if (part.added) {
        newRanges.push([newAt, newAt + length]);
        newAt += length;
      } else {
        oldAt += length;
        newAt += length;
      }
    }
    result.set(indexOf.get(left)!, oldRanges);
    result.set(indexOf.get(right)!, newRanges);
  }
  return result;
}
