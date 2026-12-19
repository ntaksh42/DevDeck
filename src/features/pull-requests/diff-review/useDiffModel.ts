import { useEffect, useMemo, useReducer, useState } from "react";
import type { PrFileDiff } from "@/lib/azdoCommands";
import { buildDiffLines, detectMoves, diffStats, indentGuides, intralineChanges } from "./diffModel";
import { languageForPath, MAX_HIGHLIGHT_CHARS, type Token } from "./syntax";

// Query data is immutable and scoped to a path and commit pair. Keep only
// counts for prefetched files, so the list doesn't retain all parsed lines.
const counts = new WeakMap<PrFileDiff, { ignoreWhitespace: boolean; stats: ReturnType<typeof diffStats> }>();

export function fileCounts(diff: PrFileDiff, ignoreWhitespace: boolean) {
  const cached = counts.get(diff);
  if (cached?.ignoreWhitespace === ignoreWhitespace) return cached.stats;
  const stats = diffStats(buildDiffLines(diff.baseContent, diff.targetContent, { ignoreWhitespace }));
  counts.set(diff, { ignoreWhitespace, stats });
  return stats;
}

type Colors = { base: Token[][] | null; target: Token[][] | null };

function prepare(diff: PrFileDiff | undefined, ignoreWhitespace: boolean) {
  const lines = diff ? buildDiffLines(diff.baseContent, diff.targetContent, { ignoreWhitespace }) : [];
  return {
    lines, ignoreWhitespace, stats: diffStats(lines),
    intraline: intralineChanges(lines), moves: detectMoves(lines), guides: indentGuides(lines),
    colors: null as Colors | null,
  };
}

export function useDiffModel(diff: PrFileDiff | undefined, ignoreWhitespace: boolean) {
  const [recent] = useState(() => new Map<PrFileDiff, ReturnType<typeof prepare>>());
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const model = useMemo(() => {
    const cached = diff && recent.get(diff);
    if (cached?.ignoreWhitespace === ignoreWhitespace) return cached;
    return prepare(diff, ignoreWhitespace);
  }, [recent, diff, ignoreWhitespace]);
  const language = diff ? languageForPath(diff.filePath) : null;
  useEffect(() => {
    if (!diff) return;
    recent.delete(diff);
    recent.set(diff, model);
    if (recent.size > 4) recent.delete(recent.keys().next().value!);
    if (model.colors || !language || typeof Worker === "undefined") return;
    const eligible = (s: string | null) => s && s.length <= MAX_HIGHLIGHT_CHARS ? s : null;
    const base = eligible(diff.baseContent);
    const target = eligible(diff.targetContent);
    if (!base && !target) return;
    // Each pending file owns its worker. Switching away cancels stale work
    // instead of queueing the next file behind a large one.
    let worker: Worker;
    try {
      worker = new Worker(new URL("./syntax.worker.ts", import.meta.url), { type: "module" });
    } catch {
      return; // Plain text remains usable when workers are blocked.
    }
    worker.onmessage = ({ data }: MessageEvent<Colors>) => {
      model.colors = data;
      worker.terminate();
      refresh();
    };
    worker.onerror = () => worker.terminate();
    worker.postMessage({ base, target, language });
    return () => {
      worker.onmessage = null;
      worker.terminate();
    };
  }, [diff, language, model, recent]);
  const { lines, stats, intraline, moves, guides, colors } = model;
  return { lines, stats, language, coloring: { intraline, moves, guides, base: colors?.base ?? null, target: colors?.target ?? null } };
}
