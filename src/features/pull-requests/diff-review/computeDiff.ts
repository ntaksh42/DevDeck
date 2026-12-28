import type { PrFileDiff } from "@/lib/azdoCommands";
import {
  buildDiffLines,
  diffStats,
  indentUnit,
  intralineChanges,
  type DiffLine,
  type WhitespaceMode,
} from "./diffModel";

export type DiffSource = Pick<PrFileDiff, "baseContent" | "targetContent" | "cacheId" | "cachedPlan">;

/** Everything the view derives from a file's two versions, syntax colors aside. */
export function prepareDiff(source: DiffSource, ignoreWhitespace: WhitespaceMode) {
  const lines = buildDiffLines(source.baseContent, source.targetContent, { ignoreWhitespace });
  return finish(lines, intralineChanges(lines));
}
export type PreparedDiff = ReturnType<typeof prepareDiff>;

function finish(lines: DiffLine[], intraline: ReturnType<typeof intralineChanges>) {
  return { lines, stats: diffStats(lines), intraline, indentUnit: indentUnit(lines) };
}

/** Raise this when lines are matched or marked differently, so plans saved by older versions are dropped. */
const PLAN_VERSION = 1;

type Plan = {
  version: number;
  mode: WhitespaceMode;
  /** Unchanged stretches: where each starts in the old and the new file, and its length. */
  runs: [number, number, number][];
  marks: [number, [number, number][]][];
};

/** The slow part of a comparison without any of the file's text, to keep next to the cached file. */
export function encodePlan(prepared: PreparedDiff, mode: WhitespaceMode): string {
  const runs: Plan["runs"] = [];
  for (const { kind, baseLine, targetLine } of prepared.lines) {
    if (kind !== "context") continue;
    const run = runs[runs.length - 1];
    if (run && run[0] + run[2] === baseLine! - 1 && run[1] + run[2] === targetLine! - 1) run[2] += 1;
    else runs.push([baseLine! - 1, targetLine! - 1, 1]);
  }
  return JSON.stringify({ version: PLAN_VERSION, mode, runs, marks: [...prepared.intraline] } satisfies Plan);
}

function* pairsOf(runs: Plan["runs"]): Generator<[number, number]> {
  for (const [old, current, length] of runs) for (let at = 0; at < length; at += 1) yield [old + at, current + at];
}

/** The comparison as saved earlier; null when there is none for this mode and version. */
export function fromPlan(source: DiffSource, mode: WhitespaceMode): PreparedDiff | null {
  if (!source.cachedPlan) return null;
  try {
    const plan = JSON.parse(source.cachedPlan) as Plan;
    if (plan.version !== PLAN_VERSION || plan.mode !== mode) return null;
    const lines = buildDiffLines(source.baseContent, source.targetContent, {
      ignoreWhitespace: mode, matches: pairsOf(plan.runs),
    });
    return finish(lines, new Map(plan.marks));
  } catch {
    return null; // Unreadable: compare again.
  }
}
