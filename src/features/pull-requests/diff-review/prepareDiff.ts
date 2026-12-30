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
 * read share one run; `signal` only stops waiting for it. Background jobs
 * reuse a single worker so large PRs do not spawn and destroy one per file.
 */
export function prepareInWorker(
  source: DiffSource,
  mode: WhitespaceMode,
  signal?: AbortSignal,
  background = false,
): Promise<PreparedDiff> {
  const ready = preparedNow(source, mode, MAX_BACKGROUND_INLINE_CHARS);
  if (ready) return Promise.resolve(ready);
  const runs = running.get(source) ?? new Map<string, Promise<PreparedDiff>>();
  running.set(source, runs);
  const key = String(mode);
  const pending = runs.get(key);
  if (pending && !background && !signal?.aborted) promoteQueuedFile(source, mode);
  const start = background ? startSharedWorker : startWorker;
  const run = pending ?? start(source, mode).finally(() => runs.delete(key));
  runs.set(key, run);
  return new Promise((resolve, reject) => {
    const stop = () => reject(new DOMException("Aborted", "AbortError"));
    if (signal?.aborted) return stop();
    signal?.addEventListener("abort", stop, { once: true });
    run.then(resolve, reject).finally(() => signal?.removeEventListener("abort", stop));
  });
}

function createDiffWorker(): Worker | null {
  try {
    return new Worker(new URL("./diff.worker.ts", import.meta.url), { type: "module" });
  } catch {
    return null; // Workers blocked: slow is better than nothing.
  }
}

function postDiff(worker: Worker, source: DiffSource, mode: WhitespaceMode): void {
  const { baseContent, targetContent, cacheId, cachedPlan } = source;
  worker.postMessage({ baseContent, targetContent, cacheId, cachedPlan, mode });
}

function finishWorkerResult(
  source: DiffSource,
  mode: WhitespaceMode,
  data: PreparedDiff & { plan?: string },
): PreparedDiff {
  const { plan } = data;
  delete data.plan;
  // Only saves time later: the diff on screen does not depend on it.
  if (source.cacheId && plan) void savePullRequestDiffPlan(source.cacheId, plan).catch(() => {});
  return remember(source, mode, data);
}

type WorkerJob = {
  source: DiffSource;
  mode: WhitespaceMode;
  resolve: (prepared: PreparedDiff) => void;
  fallback: () => void;
};

let sharedWorker: Worker | null = null;
let activeJob: WorkerJob | null = null;
const pendingJobs: WorkerJob[] = [];

/** A file opened by the reader can leave the background queue without being compared twice. */
function promoteQueuedFile(source: DiffSource, mode: WhitespaceMode) {
  const index = pendingJobs.findIndex((job) => job.source === source && job.mode === mode);
  if (index < 0) return;
  const [job] = pendingJobs.splice(index, 1);
  void startWorker(source, mode).then(job.resolve);
}

function runNextShared(): void {
  if (activeJob) return;
  const job = pendingJobs.shift();
  if (!job) return;
  sharedWorker ??= createDiffWorker();
  if (!sharedWorker) {
    job.fallback();
    while (pendingJobs.length > 0) pendingJobs.shift()!.fallback();
    return;
  }
  const worker = sharedWorker;
  activeJob = job;
  const settle = (done: () => void) => {
    if (activeJob !== job) return;
    activeJob = null;
    done();
    runNextShared();
  };
  worker.onmessage = ({ data }: MessageEvent<PreparedDiff & { plan?: string }>) => {
    settle(() => job.resolve(finishWorkerResult(job.source, job.mode, data)));
  };
  const crash = () => {
    if (activeJob !== job) return;
    if (sharedWorker === worker) sharedWorker = null;
    worker.terminate();
    settle(job.fallback);
  };
  worker.onerror = crash;
  worker.onmessageerror = crash;
  try {
    postDiff(worker, job.source, job.mode);
  } catch {
    crash();
  }
}

function startSharedWorker(source: DiffSource, mode: WhitespaceMode): Promise<PreparedDiff> {
  return new Promise((resolve) => {
    pendingJobs.push({
      source,
      mode,
      resolve,
      fallback: () => resolve(remember(source, mode, prepareDiff(source, mode))),
    });
    runNextShared();
  });
}

function startWorker(source: DiffSource, mode: WhitespaceMode): Promise<PreparedDiff> {
  return new Promise((resolve) => {
    const fallback = () => resolve(remember(source, mode, prepareDiff(source, mode)));
    const worker = createDiffWorker();
    if (!worker) {
      fallback();
      return;
    }
    worker.onmessage = ({ data }: MessageEvent<PreparedDiff & { plan?: string }>) => {
      worker.terminate();
      resolve(finishWorkerResult(source, mode, data));
    };
    const recover = () => {
      worker.terminate();
      fallback();
    };
    worker.onerror = recover;
    worker.onmessageerror = recover;
    try {
      postDiff(worker, source, mode);
    } catch {
      recover();
    }
  });
}

/** The lines of every file compared so far, for searches across the pull request. */
export type DiffCorpus = ReadonlyMap<string, DiffLine[]>;
