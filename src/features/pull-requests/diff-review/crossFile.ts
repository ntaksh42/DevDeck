import { diffWordsWithSpace } from "diff";
import { intralineChanges, pairSplitRows, type DiffLine } from "./diffModel";
import type { DiffCorpus } from "./prepareDiff";
import { lineSimilarity } from "./splitPairs";

// Patterns that show only when all files of a pull request are read together:
// code moved from one file to another, and one replacement made in many places.

/** Lines `start`–`end` (indexes into the file's diff lines). */
export type BlockSide = { path: string; start: number; end: number };
/** A removed and an added line of a moved block (indexes) that are the same line; `exact` when only indentation differs. */
export type MovedPair = { from: number; to: number; exact: boolean };
export type MovedBlock = { from: BlockSide; to: BlockSide; lines: number; changed: number; pairs: MovedPair[] };

/** Shorter lines (`}`, `return;`) are in every file. */
const MIN_SEED = 12;
/** Fewer matching lines than this is a coincidence. */
const MIN_BLOCK = 3;
/** Lines a moved block may gain or lose before it counts as ended. */
const MAX_SKIP = 2;

const tokens = (text: string) => text.match(/[\p{L}\p{N}_$]+|[^\s\p{L}\p{N}_$]/gu) ?? [];
const alike = (a: string, b: string) =>
  a.trim() === b.trim() ? 1 : a.trim() && b.trim() ? lineSimilarity(tokens(a), tokens(b)) : 0;

type Place = { path: string; index: number };

/** Code removed from one file and added to another, also when a few lines changed on the way. */
export function findMovedBlocks(corpus: DiffCorpus): MovedBlock[] {
  const removed = new Map<string, Place[]>();
  const added = new Map<string, Place[]>();
  for (const [path, lines] of corpus) {
    lines.forEach((line, index) => {
      const text = line.text.trim();
      if (line.kind === "context" || text.length < MIN_SEED) return;
      const side = line.kind === "del" ? removed : added;
      const places = side.get(text);
      if (places) places.push({ path, index });
      else side.set(text, [{ path, index }]);
    });
  }
  const used = new Set<string>();
  const blocks: MovedBlock[] = [];
  for (const [text, from] of removed) {
    const to = added.get(text);
    // A line found once on each side is safe to start from.
    if (from.length !== 1 || to?.length !== 1 || from[0].path === to[0].path) continue;
    if (used.has(`${from[0].path}:${from[0].index}`)) continue;
    const block = growBlock(corpus, from[0], to[0]);
    for (let i = block.from.start; i <= block.from.end; i += 1) used.add(`${from[0].path}:${i}`);
    if (block.lines >= MIN_BLOCK) blocks.push(block);
  }
  return blocks.sort((a, b) => b.lines - a.lines);
}

function growBlock(corpus: DiffCorpus, from: Place, to: Place): MovedBlock {
  const old = corpus.get(from.path) ?? [];
  const current = corpus.get(to.path) ?? [];
  let lines = 1;
  let changed = 0;
  const pairs: MovedPair[] = [{ from: from.index, to: to.index, exact: true }];
  const walk = (step: 1 | -1) => {
    let a = from.index;
    let b = to.index;
    for (;;) {
      const next = nextMatch(old, current, a, b, step);
      if (!next) return [a, b];
      [a, b] = [next.a, next.b];
      pairs.push({ from: a, to: b, exact: next.likeness === 1 });
      if (old[a].text.trim()) lines += 1;
      if (next.likeness < 1 || next.skipped) changed += 1;
    }
  };
  const [startA, startB] = walk(-1);
  const [endA, endB] = walk(1);
  return {
    from: { path: from.path, start: startA, end: endA },
    to: { path: to.path, start: startB, end: endB },
    lines,
    changed,
    pairs,
  };
}

/** The next alike pair of a removed and an added line, skipping at most a few on either side. */
function nextMatch(old: DiffLine[], current: DiffLine[], a: number, b: number, step: 1 | -1) {
  for (let skip = 0; skip <= MAX_SKIP * 2; skip += 1) {
    for (let onOld = 0; onOld <= Math.min(skip, MAX_SKIP); onOld += 1) {
      const onNew = skip - onOld;
      if (onNew > MAX_SKIP) continue;
      const i = a + step * (onOld + 1);
      const j = b + step * (onNew + 1);
      if (old[i]?.kind !== "del" || current[j]?.kind !== "add") continue;
      const blank = !old[i].text.trim() && !current[j].text.trim();
      const likeness = blank ? 1 : alike(old[i].text, current[j].text);
      // Past a gap only a clear match may continue the block.
      if (likeness >= (skip === 0 ? 0.5 : 0.8) && !(blank && skip > 0)) return { a: i, b: j, likeness, skipped: skip > 0 };
    }
  }
  return null;
}

/** Where a moved line's other side is, and what was edited on the way. */
export type ElsewhereLine = {
  title: string;
  /** The other side: its file and its index in that file's diff lines. */
  to: { path: string; index: number };
  /** Only on a line that also changed: the columns that did, and what they replaced. */
  edit?: { ranges: [number, number][]; was: string | null };
};

/** Longer replaced text is left to the Moved code panel. */
const MAX_WAS = 40;

/** For each line of a file that moved between files: where the other side is. */
export function movedElsewhere(blocks: MovedBlock[], corpus: DiffCorpus, path: string): Map<number, ElsewhereLine> {
  const result = new Map<number, ElsewhereLine>();
  for (const { from, to, pairs } of blocks) {
    const leaves = from.path === path;
    if (!leaves && to.path !== path) continue;
    const other = leaves ? to.path : from.path;
    for (const pair of pairs) {
      const old = corpus.get(from.path)?.[pair.from];
      const current = corpus.get(to.path)?.[pair.to];
      if (!old || !current) continue;
      const where = `${leaves ? "Moved to" : "Moved from"} ${other}:${(leaves ? current.targetLine : old.baseLine) ?? ""}`;
      const entry: ElsewhereLine = {
        to: { path: other, index: leaves ? pair.to : pair.from },
        title: `${where}${pair.exact ? "" : " and changed"} (D compares)`,
      };
      if (!pair.exact) {
        const marks = intralineChanges([old, current]);
        const replaced = [...new Set((marks.get(0) ?? []).map(([start, end]) => old.text.slice(start, end).trim()).filter(Boolean))].join(" · ");
        entry.edit = { ranges: marks.get(leaves ? 0 : 1) ?? [], was: replaced && replaced.length <= MAX_WAS ? replaced : null };
      }
      result.set(leaves ? pair.from : pair.to, entry);
    }
  }
  return result;
}

export type RepeatedLine = { path: string; index: number; line: number | null; text: string };
export type RepeatedChange = {
  before: string;
  after: string;
  /** Lines where this replacement is the only change. */
  plain: RepeatedLine[];
  /** Lines that changed in some other way as well. */
  mixed: RepeatedLine[];
};

/** Replacements made on fewer lines are quicker to read one by one. */
const MIN_REPEATS = 3;

/** Word replacements made in many places (a rename, typically), the most frequent first. */
export function findRepeatedChanges(corpus: DiffCorpus): RepeatedChange[] {
  const groups = new Map<string, RepeatedChange>();
  for (const [path, lines] of corpus) {
    if (!lines.some((line) => line.kind === "del")) continue;
    const indexOf = new Map(lines.map((line, index) => [line, index]));
    for (const { left, right } of pairSplitRows(lines)) {
      if (!left || !right || left === right) continue;
      const { replaced, other } = replacements(left.text, right.text);
      for (const key of replaced) {
        const [before, after] = key.split("\u0000");
        const group = groups.get(key) ?? { before, after, plain: [], mixed: [] };
        const found = { path, index: indexOf.get(right)!, line: right.targetLine, text: right.text };
        (replaced.size === 1 && !other ? group.plain : group.mixed).push(found);
        groups.set(key, group);
      }
    }
  }
  return [...groups.values()]
    .filter((group) => group.plain.length + group.mixed.length >= MIN_REPEATS)
    .sort((a, b) => b.plain.length + b.mixed.length - (a.plain.length + a.mixed.length));
}

/** The word-for-word replacements in a changed line, and whether anything else changed too. */
function replacements(before: string, after: string) {
  const parts = diffWordsWithSpace(before, after, { maxEditLength: 1024 });
  const replaced = new Set<string>();
  if (!parts) return { replaced, other: true };
  let other = false;
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part.added && !part.removed) continue;
    const next = parts[i + 1];
    if (part.removed && next?.added && part.value.trim() && next.value.trim()) {
      replaced.add(`${part.value.trim()}\u0000${next.value.trim()}`);
      i += 1;
    } else if (part.value.trim()) other = true;
  }
  return { replaced, other };
}

/** A file's lines (both sides of each pair) where a repeated change is all there is to see. */
export function plainRepeats(groups: RepeatedChange[], lines: DiffLine[], path: string): Set<number> {
  const added = new Set(groups.flatMap((group) => group.plain.filter((line) => line.path === path).map((line) => line.index)));
  if (added.size === 0) return added;
  const indexOf = new Map(lines.map((line, index) => [line, index]));
  for (const { left, right } of pairSplitRows(lines)) {
    if (left && right && left !== right && added.has(indexOf.get(right)!)) added.add(indexOf.get(left)!);
  }
  return added;
}
