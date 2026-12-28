/** Steps after which the best place found so far is taken, as git does for large files. */
const MAX_STEPS = 512;

/**
 * Index pairs of common items, in order. Finds most of them, not always the
 * most there can be, in time that grows with the length and not its square:
 * Myers' search from both ends, cut short after MAX_STEPS.
 */
export function matchRoughly(old: number[], current: number[]): [number, number][] {
  const a = Int32Array.from(old);
  const b = Int32Array.from(current);
  const matchOf = new Int32Array(a.length).fill(-1);
  // The furthest place reached on each diagonal, from the start and from the end.
  const shift = b.length + 1;
  const forward = new Int32Array(a.length + b.length + 3);
  const backward = new Int32Array(a.length + b.length + 3);
  const open: [number, number, number, number][] = [[0, a.length, 0, b.length]];
  while (open.length > 0) {
    let [x0, x1, y0, y1] = open.pop()!;
    while (x0 < x1 && y0 < y1 && a[x0] === b[y0]) matchOf[x0++] = y0++;
    while (x0 < x1 && y0 < y1 && a[x1 - 1] === b[y1 - 1]) matchOf[--x1] = --y1;
    if (x0 === x1 || y0 === y1) continue;
    const [x, y] = findSplit(a, b, x0, x1, y0, y1, forward, backward, shift);
    open.push([x, x1, y, y1], [x0, x, y0, y]);
  }
  const pairs: [number, number][] = [];
  matchOf.forEach((to, from) => { if (to >= 0) pairs.push([from, to]); });
  return pairs;
}

/** A place a short way of turning one stretch into the other goes through. */
function findSplit(
  a: Int32Array, b: Int32Array, x0: number, x1: number, y0: number, y1: number,
  forward: Int32Array, backward: Int32Array, shift: number,
): [number, number] {
  const low = x0 - y1;
  const high = x1 - y0;
  const start = x0 - y0;
  const end = x1 - y1;
  const odd = ((start - end) & 1) !== 0;
  let [fromStart, toStart, fromEnd, toEnd] = [start, start, end, end];
  forward[start + shift] = x0;
  backward[end + shift] = x1;
  for (let step = 1; ; step += 1) {
    if (fromStart > low) forward[--fromStart - 1 + shift] = -1;
    else fromStart += 1;
    if (toStart < high) forward[++toStart + 1 + shift] = -1;
    else toStart -= 1;
    for (let at = toStart; at >= fromStart; at -= 2) {
      let x = Math.max(forward[at - 1 + shift] + 1, forward[at + 1 + shift]);
      while (x < x1 && x - at < y1 && a[x] === b[x - at]) x += 1;
      forward[at + shift] = x;
      if (odd && at >= fromEnd && at <= toEnd && backward[at + shift] <= x) return [x, x - at];
    }
    if (fromEnd > low) backward[--fromEnd - 1 + shift] = 0x7fffffff;
    else fromEnd += 1;
    if (toEnd < high) backward[++toEnd + 1 + shift] = 0x7fffffff;
    else toEnd -= 1;
    for (let at = toEnd; at >= fromEnd; at -= 2) {
      let x = Math.min(backward[at - 1 + shift], backward[at + 1 + shift] - 1);
      while (x > x0 && x - at > y0 && a[x - 1] === b[x - at - 1]) x -= 1;
      backward[at + shift] = x;
      if (!odd && at >= fromStart && at <= toStart && x <= forward[at + shift]) return [x, x - at];
    }
    if (step < MAX_STEPS) continue;
    // Whichever side got further goes on from there.
    let ahead: [number, number] = [x0, y0];
    for (let at = toStart; at >= fromStart; at -= 2) {
      const x = Math.min(forward[at + shift], x1, y1 + at);
      if (x + x - at > ahead[0] + ahead[1]) ahead = [x, x - at];
    }
    let behind: [number, number] = [x1, y1];
    for (let at = toEnd; at >= fromEnd; at -= 2) {
      const x = Math.max(backward[at + shift], x0, y0 + at);
      if (x + x - at < behind[0] + behind[1]) behind = [x, x - at];
    }
    return ahead[0] + ahead[1] - x0 - y0 > x1 + y1 - behind[0] - behind[1] ? ahead : behind;
  }
}
