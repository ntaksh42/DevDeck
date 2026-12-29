import { startTransition, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { PrChangedFile, PullRequestChanges, ReviewPullRequestSummary } from "@/lib/azdoCommands";
import type { DiffLine, DiffStats, WhitespaceMode } from "./diffModel";
import { prepareInWorker, type DiffCorpus } from "./prepareDiff";
import { fileDiffQuery } from "./fileDiffQuery";

/** Larger pull requests are read up to here; the rest is compared when opened. */
const BATCH_SIZE = 150;
/** Files read at the same time, few enough to leave room for the one being opened. */
const PARALLEL = 3;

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

/**
 * Reads every changed file in the background, a few at a time. The file list
 * gets its line counts from this, and the searches across the pull request
 * (find, repeated changes) their text.
 */
export function useDiffCorpus(
  pr: ReviewPullRequestSummary,
  changes: PullRequestChanges | undefined,
  ignoreWhitespace: WhitespaceMode,
): DiffCorpusState {
  const client = useQueryClient();
  // Sync can correct the paths without changing either commit or the file count.
  const key = useMemo(() => JSON.stringify([
    pr.organizationId, pr.repositoryId, pr.pullRequestId, changes?.baseCommitId, changes?.targetCommitId,
    ignoreWhitespace, changes?.files.map(file => file.path),
  ]), [pr.organizationId, pr.repositoryId, pr.pullRequestId, changes, ignoreWhitespace]);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!changes) return;
    const controller = new AbortController();
    const { signal } = controller;
    const files = new Map<string, { lines: DiffLine[]; stats: DiffStats }>();
    const all = changes.files;
    let end = 0;
    let busy = false;
    let failed = false;
    let timer: number | undefined;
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
    async function read(queue: PrChangedFile[]) {
      for (let file = queue.shift(); file && !signal.aborted; file = queue.shift()) {
        try {
          const diff = await client.fetchQuery(fileDiffQuery(pr, changes, file));
          if (signal.aborted) return;
          if (diff.baseUnavailableReason || diff.targetUnavailableReason) {
            failed = true;
            continue;
          }
          const { lines, stats } = await prepareInWorker(diff, ignoreWhitespace, signal, true);
          files.set(file.path, { lines, stats });
          publish(false);
        } catch {
          failed = true;
        }
      }
    }
    function loadMore() {
      if (busy || signal.aborted || end >= all.length) return;
      busy = true;
      const queue = all.slice(end, end + BATCH_SIZE);
      end += queue.length;
      setLoaded({ key, files: new Map(files), done: false, failed, remaining: all.length - end, loadMore });
      void Promise.all(Array.from({ length: PARALLEL }, () => read(queue))).then(() => {
        busy = false;
        publish(true);
      });
    }
    if (all.length) loadMore();
    else publish(true);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
    // `changes` is replaced by equal data on every sync; the key says what it is.
  }, [client, key]); // eslint-disable-line react-hooks/exhaustive-deps

  return useMemo(() => {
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
    };
  }, [loaded, key]);
}
