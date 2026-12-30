import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { PrChangedFile, PullRequestChanges, ReviewPullRequestSummary } from "@/lib/azdoCommands";
import type { DiffLine, DiffStats, WhitespaceMode } from "./diffModel";
import { prepareInWorker, type DiffCorpus } from "./prepareDiff";
import { fileDiffQuery } from "./fileDiffQuery";

/** Larger pull requests are read up to here; the rest is compared when opened. */
const BATCH_SIZE = 150;
const DEMAND_PARALLEL = 3;
const BACKGROUND_DELAY_MS = 750;

type ReadPriority = "paused" | "background" | "interactive";

type Loaded = {
  key: string;
  files: Map<string, { lines: DiffLine[]; stats: DiffStats }>;
  done: boolean;
  failed: boolean;
  remaining: number;
  loadMore: () => void;
};

export type DiffCorpusState = {
  lines: DiffCorpus;
  stats: ReadonlyMap<string, DiffStats>;
  /** False while files are still being read. */
  done: boolean;
  /** Some files are missing: too many, or they could not be read. */
  partial: boolean;
  failed: boolean;
  remaining: number;
  loadMore?: () => void;
};

export function useDiffCorpusPriority(
  setReadPriority: (priority: ReadPriority) => void,
  path: string | undefined,
  waitingForFile: boolean,
  needsIndex: boolean,
) {
  const priority = needsIndex ? "interactive" : path && waitingForFile ? "paused" : "background";
  useEffect(() => setReadPriority(priority), [setReadPriority, priority, path]);
}

/**
 * Reads every changed file in the background, a few at a time. The file list
 * gets its line counts from this, and the searches across the pull request
 * (find, repeated changes) their text.
 */
export function useDiffCorpus(
  pr: ReviewPullRequestSummary,
  changes: PullRequestChanges | undefined,
  ignoreWhitespace: WhitespaceMode,
) {
  const client = useQueryClient();
  // Sync can correct the paths without changing either commit or the file count.
  const key = useMemo(() => JSON.stringify([
    pr.organizationId, pr.repositoryId, pr.pullRequestId, changes?.baseCommitId, changes?.targetCommitId,
    ignoreWhitespace, changes?.files.map(file => file.path),
  ]), [pr.organizationId, pr.repositoryId, pr.pullRequestId, changes, ignoreWhitespace]);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const reader = useRef<{ client: typeof client; key: string; setPriority: (priority: ReadPriority) => void } | null>(null);
  const setReadPriority = useCallback((priority: ReadPriority) => {
    if (reader.current?.key === key && reader.current.client === client) reader.current.setPriority(priority);
  }, [client, key]);

  useEffect(() => {
    if (!changes) return;
    const controller = new AbortController();
    const { signal } = controller;
    const files = new Map<string, { lines: DiffLine[]; stats: DiffStats }>();
    const all = changes.files;
    let end = 0;
    let queued: PrChangedFile[] = [];
    let reading = 0;
    let slots = 0;
    let failed = false;
    let timer: number | undefined;
    let backgroundTimer: number | undefined;
    // One update per moment, not one per file.
    const publish = (done: boolean) => {
      if (signal.aborted || (!done && timer !== undefined)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        // Cleanup cancels this timer, and publish ignores late completions.
        const next = { key, files: new Map(files), done, failed, remaining: all.length - end, loadMore };
        // Counts and search results can wait while the reader scrolls.
        startTransition(() => setLoaded(next));
      }, done ? 0 : 150);
    };
    async function read(file: PrChangedFile) {
      try {
        const diff = await client.fetchQuery(fileDiffQuery(pr, changes, file));
        if (signal.aborted) return;
        if (diff.baseUnavailableReason || diff.targetUnavailableReason) {
          failed = true;
          return;
        }
        const { lines, stats } = await prepareInWorker(diff, ignoreWhitespace, signal, true);
        files.set(file.path, { lines, stats });
        publish(false);
      } catch {
        failed = true;
      } finally {
        reading -= 1;
        if (!reading && !queued.length) publish(true);
        pump();
      }
    }
    function pump() {
      while (!signal.aborted && reading < slots && queued.length > 0) {
        reading += 1;
        void read(queued.shift()!);
      }
    }
    function setPriority(priority: ReadPriority) {
      window.clearTimeout(backgroundTimer);
      slots = priority === "interactive" ? DEMAND_PARALLEL : 0;
      if (priority === "background" && (reading > 0 || queued.length > 0)) {
        backgroundTimer = window.setTimeout(() => { slots = 1; pump(); }, BACKGROUND_DELAY_MS);
      }
      pump();
    }
    function loadMore() {
      if (reading || queued.length || signal.aborted || end >= all.length) return;
      queued = all.slice(end, end + BATCH_SIZE);
      end += queued.length;
      setLoaded({ key, files: new Map(files), done: false, failed, remaining: all.length - end, loadMore });
      pump();
    }
    reader.current = { client, key, setPriority };
    if (all.length) loadMore();
    else publish(true);
    return () => {
      controller.abort();
      reader.current = null;
      window.clearTimeout(timer);
      window.clearTimeout(backgroundTimer);
    };
    // `changes` is replaced by equal data on every sync; the key says what it is.
  }, [client, key]); // eslint-disable-line react-hooks/exhaustive-deps

  return useMemo((): DiffCorpusState & { setReadPriority: typeof setReadPriority } => {
    const current = loaded?.key === key ? loaded : null;
    const entries = [...(current?.files ?? [])];
    return {
      lines: new Map(entries.map(([path, file]) => [path, file.lines])),
      stats: new Map(entries.map(([path, file]) => [path, file.stats])),
      done: current?.done ?? false,
      partial: !!(current?.failed || current?.remaining),
      failed: current?.failed ?? false,
      remaining: current?.remaining ?? 0,
      loadMore: current?.loadMore,
      setReadPriority,
    };
  }, [loaded, key, setReadPriority]);
}
