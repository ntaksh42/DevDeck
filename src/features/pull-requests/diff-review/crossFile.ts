import { diffWordsWithSpace } from "diff";
import { pairSplitRows, type DiffLine } from "./diffModel";
import type { DiffCorpus } from "./prepareDiff";

// A pattern that shows only when all files of a pull request are read together:
// one replacement made in many places.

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
