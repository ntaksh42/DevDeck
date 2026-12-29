import { startTransition, useEffect, useMemo, useReducer, useState } from "react";
import type { PrFileDiff } from "@/lib/azdoCommands";
import type { WhitespaceMode } from "./diffModel";
import { preparedNow, prepareInWorker, type PreparedDiff } from "./prepareDiff";
import { languageForPath, MAX_HIGHLIGHT_CHARS, type Token } from "./syntax";

type Colors = { base: Token[][] | null; target: Token[][] | null };
type ColorJob = { base: string | null; target: string | null; language: string };

const EMPTY: PreparedDiff = {
  lines: [],
  stats: { added: 0, removed: 0 },
  intraline: new Map(),
  indentUnit: 4,
};

function createWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  try {
    return new Worker(new URL("./syntax.worker.ts", import.meta.url), { type: "module" });
  } catch {
    return null; // Plain text remains usable when workers are blocked.
  }
}

// Files listed one under another share a worker and take turns; a worker each
// would load the highlighter dozens of times at once.
type QueuedJob = { job: ColorJob; done: (colors: Colors) => void };
const queue: QueuedJob[] = [];
let shared: Worker | null = null;
let running: QueuedJob | null = null;

function runNext(): void {
  if (running) return;
  running = queue.shift() ?? null;
  if (!running) return;
  shared ??= createWorker();
  if (!shared) {
    running = null;
    queue.length = 0;
    return;
  }
  const finish = (colors: Colors | null) => {
    const current = running;
    running = null;
    if (colors) current?.done(colors);
    runNext();
  };
  shared.onmessage = ({ data }: MessageEvent<Colors>) => finish(data);
  const fail = () => {
    shared?.terminate();
    shared = null;
    finish(null);
  };
  shared.onerror = fail;
  shared.onmessageerror = fail;
  try {
    shared.postMessage(running.job);
  } catch {
    fail();
  }
}

/** Colors a file; returns how to give up on it. */
function highlight(job: ColorJob, background: boolean, done: (colors: Colors) => void): () => void {
  if (background) {
    const entry = { job, done };
    queue.push(entry);
    runNext();
    return () => {
      const at = queue.indexOf(entry);
      if (at >= 0) queue.splice(at, 1);
      entry.done = () => {};
    };
  }
  // The file being read owns its worker. Switching away cancels stale work
  // instead of queueing the next file behind a large one.
  const worker = createWorker();
  if (!worker) return () => {};
  worker.onmessage = ({ data }: MessageEvent<Colors>) => {
    worker.terminate();
    done(data);
  };
  worker.onerror = () => worker.terminate();
  worker.onmessageerror = () => worker.terminate();
  try {
    worker.postMessage(job);
  } catch {
    worker.terminate();
  }
  return () => {
    worker.onmessage = null;
    worker.terminate();
  };
}

/** Runs `apply` once no code is selected: drawing the colors replaces the text a selection is in. */
function whenNothingSelected(apply: () => void): () => void {
  const selecting = () => {
    const selection = window.getSelection();
    const node = selection && !selection.isCollapsed ? selection.anchorNode : null;
    return !!node?.parentElement?.closest("[data-diff-scroll]");
  };
  if (!selecting()) {
    apply();
    return () => {};
  }
  const stop = () => document.removeEventListener("selectionchange", check);
  const check = () => {
    if (selecting()) return;
    stop();
    apply();
  };
  document.addEventListener("selectionchange", check);
  return stop;
}

/** Colors of the files read last, so going back to one does not flash plain text. */
const MAX_COLORED = 40;
const colored = new Map<PrFileDiff, Colors>();

/**
 * A file's lines and how to color them. Quick diffs are ready on the first
 * render; a large one is computed in a worker while `computing` is true.
 */
export function useDiffModel(diff: PrFileDiff | undefined, ignoreWhitespace: WhitespaceMode, background = false) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const [failed, setFailed] = useState<PrFileDiff | null>(null);
  const prepared = diff ? preparedNow(diff, ignoreWhitespace) : null;
  const language = diff ? languageForPath(diff.filePath) : null;
  const waiting = !!diff && !prepared;

  useEffect(() => {
    if (!diff || !waiting) return;
    const controller = new AbortController();
    prepareInWorker(diff, ignoreWhitespace, controller.signal, background).then(refresh, () => {
      if (!controller.signal.aborted) setFailed(diff);
    });
    return () => controller.abort();
  }, [diff, ignoreWhitespace, waiting, background]);

  useEffect(() => {
    if (!diff || !language || colored.has(diff)) return;
    const eligible = (text: string | null) => (text && text.length <= MAX_HIGHLIGHT_CHARS ? text : null);
    const base = eligible(diff.baseContent);
    const target = eligible(diff.targetContent);
    if (!base && !target) return;
    let stopWaiting = () => {};
    const cancel = highlight({ base, target, language }, background, (colors) => {
      stopWaiting = whenNothingSelected(() => {
        colored.set(diff, colors);
        if (colored.size > MAX_COLORED) colored.delete(colored.keys().next().value!);
        // Every drawn row takes its colors: in small parts, so scrolling goes on meanwhile.
        startTransition(refresh);
      });
    });
    return () => {
      cancel();
      stopWaiting();
    };
  }, [diff, language, background]);

  const { lines, stats, intraline, indentUnit } = prepared ?? EMPTY;
  const colors = diff ? colored.get(diff) : undefined;
  // Kept while nothing in it changes: every row of the file is redrawn with it.
  const coloring = useMemo(
    () => ({ intraline, indentUnit, base: colors?.base ?? null, target: colors?.target ?? null }),
    [intraline, indentUnit, colors],
  );
  return {
    lines,
    stats,
    language,
    computing: waiting && failed !== diff,
    coloring,
  };
}
