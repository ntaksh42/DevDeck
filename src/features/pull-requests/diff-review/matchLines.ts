import { diffArrays } from "diff";
import { matchRoughly } from "./matchRoughly";

/** Up to this many lines are always compared in full; the time grows with the square of the lines that differ. */
const MAX_FULL = 4000;
/** Longer files are compared in full while no more lines than this differ. */
const MAX_EDITS = 1000;

/**
 * Index pairs of the lines two files have in common, in order, as many as
 * possible. Lines the other file does not have are set aside first: they can
 * match nothing, and the comparison takes time that grows with the square of
 * the lines that differ, so a rewritten file would take minutes. A long file
 * whose lines mostly moved is matched roughly for the same reason.
 */
export function matchLines(old: string[], current: string[]): [number, number][] {
  const shared = Math.min(old.length, current.length);
  let start = 0;
  while (start < shared && old[start] === current[start]) start += 1;
  let tail = 0;
  while (tail < shared - start && old[old.length - 1 - tail] === current[current.length - 1 - tail]) tail += 1;

  const ids = new Map<string, number>();
  for (let at = start; at < old.length - tail; at += 1) if (!ids.has(old[at])) ids.set(old[at], ids.size);
  const newPlaces: number[] = [];
  const known = new Set<string>();
  for (let at = start; at < current.length - tail; at += 1) {
    if (!ids.has(current[at])) continue;
    newPlaces.push(at);
    known.add(current[at]);
  }
  const oldPlaces: number[] = [];
  for (let at = start; at < old.length - tail; at += 1) if (known.has(old[at])) oldPlaces.push(at);

  const pairs: [number, number][] = [];
  for (let at = 0; at < start; at += 1) pairs.push([at, at]);
  let left = 0;
  let right = 0;
  const oldIds = oldPlaces.map((at) => ids.get(old[at])!);
  const newIds = newPlaces.map((at) => ids.get(current[at])!);
  const maxEditLength = oldIds.length + newIds.length > MAX_FULL ? MAX_EDITS : Infinity;
  const parts = diffArrays(oldIds, newIds, { maxEditLength });
  if (!parts) for (const [from, to] of matchRoughly(oldIds, newIds)) pairs.push([oldPlaces[from], newPlaces[to]]);
  for (const part of parts ?? []) {
    const count = part.value.length;
    if (part.removed) left += count;
    else if (part.added) right += count;
    else for (let step = 0; step < count; step += 1) pairs.push([oldPlaces[left++], newPlaces[right++]]);
  }
  for (let at = tail; at > 0; at -= 1) pairs.push([old.length - at, current.length - at]);
  return pairs;
}
