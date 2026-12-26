import { diffChars, diffWordsWithSpace, type Change } from "diff";
import type { DiffLine } from "./diffModel";
import { pairSplitRows } from "./splitPairs";

/** Unchanged text shorter than this between two changes counts as changed, as in the Azure DevOps diff. */
const MIN_UNCHANGED = 3;
/** Bigger blocks are compared line by line, in words. */
const MAX_BLOCK_CHARS = 20_000;
const MAX_EDITS = 768;
/**
 * Comparing takes time with the square of the edits, about 0.15 s for MAX_EDITS.
 * All blocks of a file share this much, so a file rewritten in many places does not freeze the view.
 */
const EDIT_BUDGET = MAX_EDITS ** 2;
// Leave some of the same file-wide budget for word comparisons after the
// character diff reaches its limit.
const WORD_RESERVE = Math.floor(EDIT_BUDGET / 8);

type Range = [number, number];

/** What was removed from the old text and added to the new one, as character ranges. */
function changedRanges(parts: Change[]): { before: Range[]; after: Range[] } {
  const before: Range[] = [];
  const after: Range[] = [];
  let oldAt = 0;
  let newAt = 0;
  let open: { before: Range; after: Range } | null = null;
  let unchanged = 0;
  const close = () => {
    if (open && open.before[1] > open.before[0]) before.push(open.before);
    if (open && open.after[1] > open.after[0]) after.push(open.after);
    open = null;
  };
  for (const part of parts) {
    const length = part.value.length;
    if (!part.added && !part.removed) {
      oldAt += length;
      newAt += length;
      unchanged = length;
      continue;
    }
    if (open && unchanged >= MIN_UNCHANGED) close();
    open ??= { before: [oldAt, oldAt], after: [newAt, newAt] };
    if (part.removed) oldAt += length;
    else newAt += length;
    open.before[1] = oldAt;
    open.after[1] = newAt;
    unchanged = 0;
  }
  close();
  return { before, after };
}

/**
 * Character ranges that changed inside each removed / added line, keyed by
 * index into `lines`. A run of changed lines is compared as one text, so a
 * rewritten line shows what is left of it, wherever that went. A run that only
 * removes or only adds has no ranges: see `oneSidedChanges`.
 */
export function intralineChanges(lines: DiffLine[]): Map<number, Range[]> {
  const result = new Map<number, Range[]>();
  const budget = { left: EDIT_BUDGET };
  let at = 0;
  while (at < lines.length) {
    if (lines[at].kind === "context") {
      at += 1;
      continue;
    }
    const removed: number[] = [];
    const added: number[] = [];
    for (; at < lines.length && lines[at].kind !== "context"; at += 1) (lines[at].kind === "del" ? removed : added).push(at);
    if (removed.length > 0 && added.length > 0) markBlock(lines, removed, added, result, budget);
  }
  return result;
}

function markBlock(lines: DiffLine[], removed: number[], added: number[], result: Map<number, Range[]>, budget: { left: number }) {
  if (budget.left === 0) return;
  const length = [...removed, ...added].reduce((sum, index) => sum + lines[index].text.length + 1, 0);
  const text = (indexes: number[]) => indexes.map((index) => lines[index].text).join("\n");
  const before = text(removed);
  const after = text(added);
  const maxEdits = Math.floor(Math.sqrt(Math.max(0, budget.left - WORD_RESERVE)));
  // The lengths alone can tell that there are too many edits.
  const small = maxEdits > 0 && length <= MAX_BLOCK_CHARS && Math.abs(before.length - after.length) <= maxEdits;
  const parts = small ? diffChars(before, after, { maxEditLength: maxEdits }) : undefined;
  if (parts) {
    // `count` is what maxEditLength limits; `value.length` is twice that for emoji.
    const edits = parts.reduce((sum, part) => sum + (part.added || part.removed ? part.count! : 0), 0);
    budget.left = Math.max(0, budget.left - edits ** 2);
    const ranges = changedRanges(parts);
    toLines(lines, removed, ranges.before, result);
    toLines(lines, added, ranges.after, result);
    return;
  }
  if (small) budget.left = WORD_RESERVE;
  if (budget.left === 0) return;
  const indexOf = new Map([...removed, ...added].map((index) => [lines[index], index]));
  for (const { left, right } of pairSplitRows([...removed, ...added].map((index) => lines[index]))) {
    // A minified file can be a single enormous line: too expensive to compare, so all of it counts as changed.
    if (budget.left === 0) break;
    const maxEditLength = Math.floor(Math.sqrt(budget.left));
    const words = left && right && left.text.length + right.text.length <= MAX_BLOCK_CHARS
      ? diffWordsWithSpace(left.text, right.text, { maxEditLength })
      : undefined;
    if (left && right && left.text.length + right.text.length <= MAX_BLOCK_CHARS) {
      const edits = words ? words.reduce((sum, part) => sum + (part.added || part.removed ? part.count! : 0), 0) : maxEditLength;
      budget.left = Math.max(0, budget.left - edits ** 2);
    }
    const ranges = words ? changedRanges(words) : { before: [[0, left?.text.length ?? 0] as Range], after: [[0, right?.text.length ?? 0] as Range] };
    if (left) toLines(lines, [indexOf.get(left)!], ranges.before, result);
    if (right) toLines(lines, [indexOf.get(right)!], ranges.after, result);
  }
}

/** Cuts ranges of the joined text of `indexes` at the line ends. */
function toLines(lines: DiffLine[], indexes: number[], ranges: Range[], result: Map<number, Range[]>) {
  let start = 0;
  let next = 0;
  for (const index of indexes) {
    const end = start + lines[index].text.length;
    const found: Range[] = [];
    while (next < ranges.length && ranges[next][1] <= start) next += 1;
    for (let i = next; i < ranges.length && ranges[i][0] < end; i += 1) {
      const from = Math.max(ranges[i][0], start) - start;
      const to = Math.min(ranges[i][1], end) - start;
      if (to > from) found.push([from, to]);
    }
    if (found.length > 0) result.set(index, found);
    start = end + 1;
  }
}
