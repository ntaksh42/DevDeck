import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { PrChangedFile, PullRequestChanges, ReviewPullRequestSummary } from "@/lib/azdoCommands";
import type { DiffLine, DiffStats, WhitespaceMode } from "./diffModel";
import { prepareInWorker, type DiffCorpus } from "./prepareDiff";
import { fileDiffQuery } from "./fileDiffQuery";

/** Larger pull requests are read up to here; the rest is compared when opened. */
export const MAX_CORPUS_FILES = 150;
/** Files read at the same time, few enough to leave room for the one being opened. */
const PARALLEL = 3;

type Loaded = { key: string; files: Map<string, { lines: DiffLine[]; stats: DiffStats }>; done: boolean; failed: boolean };

export type DiffCorpusState = {
  lines: DiffCorpus;
  stats: ReadonlyMap<string, DiffStats>;
  /** False while files are still being read. */
  done: boolean;
  /** Some files are missing: too many, or they could not be read. */
  partial: boolean;
};

/**
 * Reads every changed file in the background, a few at a time. The file list
 * gets its line counts from this, and the searches across the pull request
 * (find, moved code, repeated changes) their text.
 */
export function useDiffCorpus(
  pr: ReviewPullRequestSummary,
  changes: PullRequestChanges | undefined,
  ignoreWhitespace: WhitespaceMode,
): DiffCorpusState {
  const client = useQueryClient();
  const key = [pr.organizationId, pr.repositoryId, pr.pullRequestId, changes?.baseCommitId, changes?.targetCommitId, ignoreWhitespace].join("|");
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!changes) return;
    const controller = new AbortController();
    const { signal } = controller;
    const files = new Map<string, { lines: DiffLine[]; stats: DiffStats }>();
    const queue: PrChangedFile[] = changes.files.slice(0, MAX_CORPUS_FILES);
    let failed = false;
    let timer: number | undefined;
    // One update per moment, not one per file.
    const publish = (done: boolean) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!signal.aborted) setLoaded({ key, files: new Map(files), done, failed });
      }, done ? 0 : 150);
    };
    async function read() {
      for (let file = queue.shift(); file && !signal.aborted; file = queue.shift()) {
        try {
          const diff = await client.fetchQuery(fileDiffQuery(pr, changes, file));
          if (signal.aborted) return;
          if (diff.baseUnavailableReason || diff.targetUnavailableReason) continue;
          const { lines, stats } = await prepareInWorker(diff, ignoreWhitespace, signal);
          files.set(file.path, { lines, stats });
          publish(false);
        } catch {
          failed = true;
        }
      }
    }
    void Promise.all(Array.from({ length: PARALLEL }, read)).then(() => publish(true));
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
    // `changes` is replaced by equal data on every sync; the key says what it is.
  }, [client, key, !changes]); // eslint-disable-line react-hooks/exhaustive-deps

  return useMemo(() => {
    const current = loaded?.key === key ? loaded : null;
    const entries = [...(current?.files ?? [])];
    return {
      lines: new Map(entries.map(([path, file]) => [path, file.lines])),
      stats: new Map(entries.map(([path, file]) => [path, file.stats])),
      done: current?.done ?? false,
      partial: (current?.failed ?? false) || (changes?.files.length ?? 0) > MAX_CORPUS_FILES,
    };
  }, [loaded, key, changes?.files.length]);
}
