import { savePullRequestDiffPlan } from "@/lib/azdoCommands";
import { fromPlan, prepareDiff, type DiffSource, type PreparedDiff } from "./computeDiff";
import type { DiffLine, WhitespaceMode } from "./diffModel";

export { prepareDiff, type DiffSource, type PreparedDiff } from "./computeDiff";

/**
 * Above this many characters comparing can freeze typing and scrolling: the
 * time grows with the square of the changed lines, over a second at 60,000.
 */
const MAX_INLINE_CHARS = 20_000;
/** For files read in the background: up to 150 follow each other, so their pauses add up. */
const MAX_BACKGROUND_INLINE_CHARS = 4_000;
/** Rebuilding a saved comparison takes time with the length of the file only. */
const MAX_INLINE_PLAN_CHARS = 2_000_000;

const cache = new WeakMap<DiffSource, Map<string, PreparedDiff>>();

/** Keeps the first result: the lines on screen must not be replaced by an equal copy. */
function remember(source: DiffSource, mode: WhitespaceMode, prepared: PreparedDiff): PreparedDiff {
  const known = cache.get(source)?.get(String(mode));
  if (known) return known;
  const byMode = cache.get(source) ?? new Map<string, PreparedDiff>();
  byMode.set(String(mode), prepared);
  cache.set(source, byMode);
  return prepared;
}

/** The result when it is known or quick to get; null when it must be computed in a worker. */
export function preparedNow(source: DiffSource, mode: WhitespaceMode, limit = MAX_INLINE_CHARS): PreparedDiff | null {
  const known = cache.get(source)?.get(String(mode));
  if (known) return known;
  const size = (source.baseContent?.length ?? 0) + (source.targetContent?.length ?? 0);
  const saved = size <= MAX_INLINE_PLAN_CHARS ? fromPlan(source, mode) : null;
  if (saved) return remember(source, mode, saved);
  // Additions and deletions still need line numbers and their indent step.
  if (size > limit && typeof Worker !== "undefined") return null;
  return remember(source, mode, prepareDiff(source, mode));
}

const running = new WeakMap<DiffSource, Map<string, Promise<PreparedDiff>>>();

/**
 * Computes a large diff off the main thread. The open file and the background
 * read share one run; `signal` only stops waiting for it.
 */
export function prepareInWorker(source: DiffSource, mode: WhitespaceMode, signal?: AbortSignal): Promise<PreparedDiff> {
  const ready = preparedNow(source, mode, MAX_BACKGROUND_INLINE_CHARS);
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
    worker.onmessage = ({ data }: MessageEvent<PreparedDiff & { plan?: string }>) => {
      worker.terminate();
      const { plan } = data;
      delete data.plan;
      // Only saves time later: the diff on screen does not depend on it.
      if (source.cacheId && plan) void savePullRequestDiffPlan(source.cacheId, plan).catch(() => {});
      resolve(remember(source, mode, data));
    };
    const recover = () => {
      worker.terminate();
      fallback();
    };
    worker.onerror = recover;
    try {
      const { baseContent, targetContent, cacheId, cachedPlan } = source;
      worker.postMessage({ baseContent, targetContent, cacheId, cachedPlan, mode });
    } catch {
      recover();
    }
  });
}

/** The lines of every file compared so far, for searches across the pull request. */
export type DiffCorpus = ReadonlyMap<string, DiffLine[]>;
