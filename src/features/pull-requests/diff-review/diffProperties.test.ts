import { matchLines } from "./matchLines";
import { describe, expect, it } from "vitest";
import { lineMapper } from "./commentVersions";
import { buildDiffLines, buildSegments, changeStarts, diffStats, indentGuides, intralineChanges, oldText, pairSplitRows, type WhitespaceMode } from "./diffModel";
import { ESTIMATED_ROW_HEIGHT, RowHeights } from "./diffWindow";
import { expandSegmentsWithGaps, nearestGapToExpand, stepGapExpansion, type GapAction } from "./PrDiffGapBar";
import { findInText } from "./searchQuery";
import { buildDisplayItems } from "./splitItems";

// Rules that must hold for any pair of files, checked on generated ones. The
// seed is in the test name, so a failure always comes back.

function random(seed: number) {
  let state = seed + 0x6d2b79f5;
  const next = () => {
    state = Math.imul(state ^ (state >>> 15), state | 1);
    state ^= state + Math.imul(state ^ (state >>> 7), state | 61);
    return ((state ^ (state >>> 14)) >>> 0) / 4294967296;
  };
  const below = (limit: number) => Math.floor(next() * limit);
  return { below, pick: <T,>(from: readonly T[]) => from[below(from.length)] };
}
type Random = ReturnType<typeof random>;

const LINES = ["", " ", "\t", "}", "  }", "foo(a, b);", "foo( a,b );", "  foo(a, b);", "\tfoo(a, b);", "foo(a, c);", "class A {", "日本語の行", "日本語 の行", "絵文字👩‍💻です", "a\u2028b", "İstanbul", "return x;"];
const ENDS = ["\n", "\r\n", "\r"];

function files(rand: Random): [string, string] {
  const size = rand.below(rand.pick([4, 12, 60]));
  const old = Array.from({ length: size }, () => rand.pick(LINES));
  const current = old.flatMap((line) => {
    const what = rand.below(12);
    if (what === 0) return [];
    if (what === 1) return [line, rand.pick(LINES)];
    if (what === 2) return [rand.pick(LINES)];
    if (what === 3) return [`  ${line} `];
    return [line];
  });
  const text = (lines: string[]) => lines.join(rand.pick(ENDS)) + (rand.below(2) ? "\n" : "");
  return [text(old), text(current)];
}

/** What the files' lines are, worked out without the code under test. */
function linesOf(text: string): string[] {
  const all = text.split(/\r\n|\r|\n/);
  if (all[all.length - 1] === "") all.pop();
  return all;
}

const same = (a: string, b: string, mode: WhitespaceMode) =>
  mode === "all" ? a.replace(/\s/g, "") === b.replace(/\s/g, "") : mode ? a.trim() === b.trim() : a === b;

const SEEDS = Array.from({ length: 150 }, (_, seed) => seed);
const MODES: WhitespaceMode[] = [false, true, "all"];

describe("diff rules on generated files", () => {
  it.each(MODES)("rebuilds both files from the diff (whitespace: %s)", (mode) => {
    for (const seed of SEEDS) {
      const [base, target] = files(random(seed));
      const lines = buildDiffLines(base, target, { ignoreWhitespace: mode });
      const left = lines.filter((line) => line.kind !== "add");
      const right = lines.filter((line) => line.kind !== "del");
      expect(left.map(oldText), `seed ${seed}`).toEqual(linesOf(base));
      expect(right.map((line) => line.text), `seed ${seed}`).toEqual(linesOf(target));
      expect(left.map((line) => line.baseLine)).toEqual(left.map((_, index) => index + 1));
      expect(right.map((line) => line.targetLine)).toEqual(right.map((_, index) => index + 1));
      for (const line of lines) if (line.kind === "context") expect(same(oldText(line), line.text, mode), `seed ${seed}`).toBe(true);
      expect(diffStats(lines)).toEqual({ added: right.length - lines.filter((l) => l.kind === "context").length, removed: left.length - lines.filter((l) => l.kind === "context").length });
    }
  });

  it("keeps every line in order through folding, opening gaps and the split view", () => {
    for (const seed of SEEDS) {
      const rand = random(seed);
      const [base, target] = files(rand);
      const lines = buildDiffLines(base, target);
      const keep = new Set(Array.from({ length: rand.below(3) }, () => rand.below(lines.length)));
      const segments = buildSegments(lines, { keep });
      expect(segments.flatMap((segment) => segment.rows), `seed ${seed}`).toEqual(lines);
      let open = new Set<number>();
      for (let step = 0; step < 6; step += 1) {
        for (const segment of segments) {
          if (segment.kind !== "gap") continue;
          expect(lines[segment.id]).toBe(segment.rows[0]);
          expect(segment.rows.every((line) => line.kind === "context")).toBe(true);
          open = stepGapExpansion(open, segment.id, segment.rows.length, rand.pick<GapAction>(["head", "tail", "all", "fold"]), 2);
        }
        const chunks = expandSegmentsWithGaps(segments, open, 2);
        expect(chunks.flatMap((chunk) => (chunk.kind === "rows" ? chunk.rows : chunk.kind === "gapBar" ? chunk.hiddenRows : [])), `seed ${seed}`).toEqual(lines);
      }
      const indexOf = new Map(lines.map((line, index) => [line, index] as const));
      const drawn = buildDisplayItems(segments, new Set(lines.keys()), true, indexOf).flatMap((item) => (item.kind === "split" ? [item] : []));
      expect(drawn.flatMap((row) => row.left ?? [])).toEqual(lines.filter((line) => line.kind !== "add"));
      expect(drawn.flatMap((row) => row.right ?? [])).toEqual(lines.filter((line) => line.kind !== "del"));
      expect(new Set(drawn.map((row) => row.key)).size, `seed ${seed}`).toBe(drawn.length);
    }
  });

  it("E opens every gap in the end, wherever the cursor is", () => {
    for (const seed of SEEDS) {
      const rand = random(seed);
      const text = Array.from({ length: 200 }, (_, index) => `line ${index}`);
      const lines = buildDiffLines(text.join("\n"), text.map((line) => (rand.below(60) ? line : `${line}!`)).join("\n"));
      const segments = buildSegments(lines);
      const cursor = rand.below(lines.length);
      let open: ReadonlySet<number> = new Set();
      for (let presses = 0; presses < 100; presses += 1) {
        const gap = nearestGapToExpand(lines, segments, open, cursor);
        if (!gap) break;
        const next = stepGapExpansion(open, gap.id, gap.totalRows, gap.action);
        expect(next.size, `seed ${seed}`).toBeGreaterThan(open.size);
        open = next;
      }
      expect(nearestGapToExpand(lines, segments, open, cursor)).toBeNull();
    }
  });

  it("marks the changed words inside the line, without overlaps", () => {
    for (const seed of SEEDS) {
      const lines = buildDiffLines(...files(random(seed)));
      for (const [index, ranges] of intralineChanges(lines)) {
        let end = -1;
        for (const [from, to] of ranges) {
          expect(from, `seed ${seed}`).toBeGreaterThan(end);
          expect(to).toBeGreaterThan(from);
          end = to;
        }
        expect(end).toBeLessThanOrEqual(lines[index].text.length);
      }
      for (const { left, right } of pairSplitRows(lines)) if (left && right && left !== right) expect([left.kind, right.kind]).toEqual(["del", "add"]);
      const { levels } = indentGuides(lines);
      expect(levels).toHaveLength(lines.length);
      expect(levels.every((level) => level >= 0)).toBe(true);
      const starts = changeStarts(lines);
      expect(starts.every((start) => lines[start].kind !== "context" && (start === 0 || lines[start - 1].kind === "context"))).toBe(true);
    }
  });

  it("moves a comment only to a line with the same text", () => {
    for (const seed of SEEDS) {
      const [from, to] = files(random(seed));
      const move = lineMapper(from, to);
      const [old, current] = [linesOf(from), linesOf(to)];
      let last = 0;
      old.forEach((text, index) => {
        const line = move(index + 1);
        if (line == null) return;
        expect(current[line - 1], `seed ${seed}`).toBe(text);
        expect(line).toBeGreaterThan(last);
        last = line;
      });
    }
  });

  it("finds a row at any scroll position after rows were measured", () => {
    for (const seed of SEEDS) {
      const rand = random(seed);
      const count = 1 + rand.below(300);
      const real = new Array<number>(count).fill(ESTIMATED_ROW_HEIGHT);
      const heights = new RowHeights(count);
      for (let round = 0; round < 5; round += 1) {
        const start = rand.below(count);
        const measured = Array.from({ length: Math.min(count - start, rand.below(40)) }, () => 1 + rand.below(90));
        heights.measure(start, measured);
        real.splice(start, measured.length, ...measured);
      }
      const y = rand.below(count * 30);
      let row = 0;
      let top = 0;
      while (row < count - 1 && top + real[row] <= y) top += real[row++];
      expect(heights.rowAt(y), `seed ${seed}`).toBe(row);
      expect(heights.top(row)).toBe(top);
    }
  });

  it("reports hits at the place the text is, also when folding case changes its length", () => {
    const options = { caseSensitive: false, wholeWord: false, regex: false };
    for (const seed of SEEDS) {
      const rand = random(seed);
      const text = Array.from({ length: 4 }, () => rand.pick(LINES)).join(" ");
      const from = rand.below(text.length - 1);
      const query = text.slice(from, from + 1 + rand.below(6));
      if (/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(query)) continue;
      const hits = findInText(text, query, options)!;
      expect(hits.length, `seed ${seed}`).toBeGreaterThan(0);
      for (const { start, end } of hits) expect(text.slice(start, end).length).toBe(query.length);
    }
  });

  it("pairs as many lines as a full comparison would", () => {
    for (const seed of SEEDS) {
      const rand = random(seed);
      const some = () => Array.from({ length: rand.below(30) }, () => "abcdefgh"[rand.below(8)]);
      const [old, current] = [some(), some()];
      const best = Array.from({ length: old.length + 1 }, () => new Array<number>(current.length + 1).fill(0));
      for (let a = 1; a <= old.length; a += 1) {
        for (let b = 1; b <= current.length; b += 1) {
          best[a][b] = old[a - 1] === current[b - 1] ? best[a - 1][b - 1] + 1 : Math.max(best[a - 1][b], best[a][b - 1]);
        }
      }
      expect(matchLines(old, current).length, `seed ${seed}`).toBe(best[old.length][current.length]);
    }
  });
});
