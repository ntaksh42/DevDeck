import type { PrFileDiff } from "@/lib/azdoCommands";
import {
  buildDiffLines,
  detectMoves,
  diffStats,
  indentGuides,
  intralineChanges,
  type DiffLine,
  type WhitespaceMode,
} from "./diffModel";

export type DiffSource = Pick<PrFileDiff, "baseContent" | "targetContent">;

/** Everything the view derives from a file's two versions, syntax colors aside. */
export function prepareDiff(source: DiffSource, ignoreWhitespace: WhitespaceMode) {
  const lines = buildDiffLines(source.baseContent, source.targetContent, { ignoreWhitespace });
  return {
    lines,
    stats: diffStats(lines),
    intraline: intralineChanges(lines),
    moves: detectMoves(lines),
    guides: indentGuides(lines),
  };
}
export type PreparedDiff = ReturnType<typeof prepareDiff>;

/** Above this many characters comparing takes long enough to freeze typing and scrolling. */
const MAX_INLINE_CHARS = 60_000;

const cache = new WeakMap<DiffSource, Map<string, PreparedDiff>>();

function remember(source: DiffSource, mode: WhitespaceMode, prepared: PreparedDiff): PreparedDiff {
  const byMode = cache.get(source) ?? new Map<string, PreparedDiff>();
  byMode.set(String(mode), prepared);
  cache.set(source, byMode);
  return prepared;
}

/** The result when it is known or quick to get; null when it must be computed in a worker. */
export function preparedNow(source: DiffSource, mode: WhitespaceMode): PreparedDiff | null {
  const known = cache.get(source)?.get(String(mode));
  if (known) return known;
  const size = (source.baseContent?.length ?? 0) + (source.targetContent?.length ?? 0);
  // A one-sided file has nothing to compare.
  const quick = size <= MAX_INLINE_CHARS || !source.baseContent || !source.targetContent;
  if (!quick && typeof Worker !== "undefined") return null;
  return remember(source, mode, prepareDiff(source, mode));
}

const running = new WeakMap<DiffSource, Map<string, Promise<PreparedDiff>>>();

/**
 * Computes a large diff off the main thread. The open file and the background
 * read share one run; `signal` only stops waiting for it.
 */
export function prepareInWorker(source: DiffSource, mode: WhitespaceMode, signal?: AbortSignal): Promise<PreparedDiff> {
  const ready = preparedNow(source, mode);
  if (ready) return Promise.resolve(ready);
  const runs = running.get(source) ?? new Map<string, Promise<PreparedDiff>>();
  running.set(source, runs);
  const run = runs.get(String(mode)) ?? startWorker(source, mode).finally(() => runs.delete(String(mode)));
  runs.set(String(mode), run);
  return new Promise((resolve, reject) => {
    const stop = () => reject(new DOMException("Aborted", "AbortError"));
    if (signal?.aborted) return stop();
    signal?.addEventListener("abort", stop, { once: true });
    run.then(resolve, reject).finally(() => signal?.removeEventListener("abort", stop));
  });
}

function startWorker(source: DiffSource, mode: WhitespaceMode): Promise<PreparedDiff> {
  return new Promise((resolve) => {
    const fallback = () => resolve(remember(source, mode, prepareDiff(source, mode)));
    let worker: Worker;
    try {
      worker = new Worker(new URL("./diff.worker.ts", import.meta.url), { type: "module" });
    } catch {
      fallback(); // Workers blocked: slow is better than nothing.
      return;
    }
    worker.onmessage = ({ data }: MessageEvent<PreparedDiff>) => {
      worker.terminate();
      resolve(remember(source, mode, data));
    };
    worker.onerror = () => {
      worker.terminate();
      fallback();
    };
    worker.postMessage({ baseContent: source.baseContent, targetContent: source.targetContent, mode });
  });
}

/** The lines of every file compared so far, for searches across the pull request. */
export type DiffCorpus = ReadonlyMap<string, DiffLine[]>;
