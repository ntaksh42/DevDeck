import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getPullRequestReview,
  listPullRequestChanges,
  listPullRequestChangesForRange,
  listPullRequestChangesSince,
  listPullRequestCommits,
  listPullRequestIterations,
  prLocator,
  type PrChangedFile,
  type PrThread,
  type PullRequestChanges,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { commitReadBefore, markRead } from "@/lib/readCommits";
import { isPassing, SETTLE_MS } from "@/lib/settledFetch";
import { reviewTriageKey } from "../myReviewsHelpers";
import { isAuthoredRow } from "../toReviewSummary";
import { sameVersion } from "./commentVersions";
import { fileDiffQuery } from "./fileDiffQuery";
import { orderedFiles } from "./fileTree";
import { filterFiles, type FileFilter } from "./fileFilter";
import { listRows } from "./listRows";
import type { DiffStats } from "./diffModel";
import { diffRangeKey, type DiffRange } from "./PrDiffRangeSelect";

/**
 * Keeps the version being read on screen when a sync brings in a new push, so
 * the code does not change under the reader. `update` switches to the new one.
 */
export function useHeldChanges(latest: PullRequestChanges | undefined) {
  const [held, setHeld] = useState<PullRequestChanges | undefined>(latest);
  // An unchanged version still takes the newer object (e.g. a corrected file list).
  if (latest && latest !== held && (!held || sameVersion(held, latest))) setHeld(latest);
  return {
    shown: held ?? latest,
    newPush: !!held && !!latest && !sameVersion(held, latest),
    update: () => setHeld(latest),
  };
}

/** How many files of the pull request differ between two of its versions. */
export function changedFileCount(shown: PullRequestChanges | undefined, latest: PullRequestChanges | undefined): number {
  if (!shown || !latest || sameVersion(shown, latest)) return 0;
  const before = new Map(shown.files.map((file) => [file.path, file.contentId]));
  const now = new Set(latest.files.map((file) => file.path));
  // Without a content id a file in both versions cannot be compared, so it is left out.
  return latest.files.filter((file) => !before.has(file.path) || (before.get(file.path) ?? null) !== (file.contentId ?? null)).length
    + shown.files.filter((file) => !now.has(file.path)).length;
}

export function pullRequestChangesQuery(pr: ReviewPullRequestSummary) {
  return {
    queryKey: ["pullRequestChanges", pr.organizationId, pr.repositoryId, pr.pullRequestId] as const,
    queryFn: () => listPullRequestChanges(prLocator(pr)),
    staleTime: 5 * 60_000,
    retry: false as const,
  };
}

/**
 * Everything the file review reads about the pull request. The changed-file
 * and review queries share their keys with the PR preview, so opening the
 * review costs no extra request when the preview already loaded them.
 *
 * `changes` is what the range on screen compares; `latest` is the newest full
 * version, which the threads' line numbers belong to.
 */
export function usePrDiffData(pr: ReviewPullRequestSummary, range: DiffRange) {
  const key = [pr.organizationId, pr.repositoryId, pr.pullRequestId] as const;
  const latestQuery = useQuery(pullRequestChangesQuery(pr));
  const latest = latestQuery.data;
  const held = useHeldChanges(latest);

  const rangeQuery = useQuery({
    queryKey: ["pullRequestChangesRange", ...key, diffRangeKey(range)],
    queryFn: () =>
      listPullRequestChangesForRange({
        ...prLocator(pr),
        ...(range.kind === "iteration" ? { iterationId: range.iterationId, compareTo: range.compareTo } : {}),
        ...(range.kind === "commit" ? { commitId: range.commitId } : {}),
      }),
    enabled: range.kind === "iteration" || range.kind === "commit",
    staleTime: 5 * 60_000,
    retry: false,
  });

  const iterationsQuery = useQuery({
    queryKey: ["pullRequestIterations", ...key, held.shown?.targetCommitId],
    queryFn: () => listPullRequestIterations(prLocator(pr)),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const commitsQuery = useQuery({
    queryKey: ["pullRequestCommits", ...key, held.shown?.targetCommitId],
    queryFn: () => listPullRequestCommits(prLocator(pr)),
    staleTime: 5 * 60_000,
    retry: false,
  });

  // Kept while the files are open, as showing them marks them as read below. The
  // version shown can be newer than the one in the list, so it is looked up again.
  const shownCommit = held.shown?.targetCommitId;
  const [compared, setCompared] = useState(() => ({ to: pr.sourceCommitId, from: commitReadBefore(reviewTriageKey(pr), pr.sourceCommitId) }));
  if (shownCommit && shownCommit !== compared.to) {
    const kept = compared.from !== shownCommit ? compared.from : null;
    setCompared({ to: shownCommit, from: kept ?? commitReadBefore(reviewTriageKey(pr), shownCommit) });
  }
  const previousCommit = compared.from;
  const sinceQuery = useQuery({
    queryKey: ["pullRequestChangesSince", ...key, previousCommit, held.shown?.targetCommitId ?? pr.sourceCommitId],
    queryFn: () => listPullRequestChangesSince({ ...prLocator(pr), previousCommitId: previousCommit ?? "" }),
    enabled: !!previousCommit && !!held.shown,
    staleTime: Infinity,
    retry: false,
  });
  const since = useMemo(() => {
    if (!sinceQuery.data) return undefined;
    // A merge from the target branch brings in files that are not in the PR.
    const inPr = new Set((held.shown?.files ?? []).map((file) => file.path));
    return { ...sinceQuery.data, files: sinceQuery.data.files.filter((file) => inPr.has(file.path)) };
  }, [sinceQuery.data, held.shown]);

  const reviewQuery = useQuery({
    queryKey: ["prReview", ...key],
    queryFn: () => getPullRequestReview(prLocator(pr)),
  });

  const sincePaths = useMemo(() => new Set((since?.files ?? []).map((file) => file.path)), [since]);
  const isNew = useCallback((file: PrChangedFile) => sincePaths.has(file.path), [sincePaths]);

  const changes = range.kind === "all" ? held.shown : range.kind === "since" ? since : rangeQuery.data;
  // One commit or an older update is only a part of what there is to read.
  const readCommit = changes && (range.kind === "all" || range.kind === "since") ? shownCommit : null;
  // A cached version can be older than the list; one fetched just now cannot.
  const behind = latestQuery.isFetchedAfterMount && !latestQuery.isError && !held.newPush ? pr.sourceCommitId : null;
  useEffect(() => {
    if (!isAuthoredRow(pr)) markRead(reviewTriageKey(pr), readCommit, behind);
  }, [pr, readCommit, behind]);
  const source = range.kind === "all" ? latestQuery : range.kind === "since" ? sinceQuery : rangeQuery;
  return {
    changes,
    changesError: !changes && source.isError ? source.error : null,
    latest,
    /** All changes, at the version being read. */
    whole: held.shown,
    newPush: held.newPush,
    showNewPush: held.update,
    newPushFiles: useMemo(() => changedFileCount(held.shown, latest), [held.shown, latest]),
    iterations: iterationsQuery.data ?? [],
    commits: commitsQuery.data ?? [],
    reviewQuery,
    sincePaths,
    /** Undefined when there is nothing to compare with; empty while the comparison loads. */
    comparedPaths: previousCommit && !sinceQuery.isError ? sincePaths : undefined,
    newUnavailable: !previousCommit
      ? "no push since an earlier review is recorded"
      : sinceQuery.isError
        ? "the changes since your last review could not be loaded"
        : null,
    /** Changed since the last review. */
    isNew,
    previousCommit,
    /** There is nothing to show for the changes since the last review. */
    sinceIsEmpty: (!!held.shown && !previousCommit) || sinceQuery.isError || latestQuery.isError || since?.files.length === 0,
  };
}

/**
 * The open file's diff; the next file is fetched meanwhile so J shows it at
 * once. While files go by quickly, only the one stopped on is fetched.
 */
export function useOpenFileDiff(
  pr: ReviewPullRequestSummary,
  changes: PullRequestChanges | undefined,
  selected: PrChangedFile | null,
  next: PrChangedFile | null,
) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!changes || !selected) return;
    const fetch = () => {
      for (const file of [selected, next]) if (file) void queryClient.prefetchQuery(fileDiffQuery(pr, changes, file));
    };
    if (!isPassing({ list: `diff:${pr.repositoryId}:${pr.pullRequestId}`, id: selected.path })) return fetch();
    const timer = window.setTimeout(fetch, SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [changes, selected, next, pr, queryClient]);
  return useQuery({
    ...fileDiffQuery(pr, changes, selected),
    // The effect above sends the first request; a failed one is retried here.
    enabled: ({ state }) => !!changes && !!selected && (state.fetchStatus !== "idle" || state.status !== "pending"),
  });
}

/** A sorted list has no folder order to step from, so the open file stays in it after V. */
const isSorted = (filter: FileFilter) => filter.flat || (filter.sort ?? "folder") !== "folder";

/** The files to list after the filters. */
function listFiles(
  changes: PullRequestChanges | undefined,
  threads: PrThread[],
  selectedPath: string | null,
  filter: FileFilter,
  isViewed: (file: PrChangedFile) => boolean,
  facts: { since?: ReadonlySet<string>; stats?: ReadonlyMap<string, DiffStats> } = {},
) {
  const allFiles = changes?.files ?? [];
  const matches = filterFiles(allFiles, filter, threads, facts.since);
  const listed = filter.status === "All" ? matches : matches.filter((file) =>
    isViewed(file) === (filter.status === "Viewed") || (isSorted(filter) && file.path === selectedPath));
  const tree = listRows(listed, filter, threads, facts.stats);
  return { allFiles, tree, files: orderedFiles(tree) };
}

/** Which of them is open, and the one after it. */
function pickFile(list: ReturnType<typeof listFiles>, selectedPath: string | null, isViewed: (file: PrChangedFile) => boolean) {
  const { allFiles, files } = list;
  // An older range may omit the selected path. Show its first file without
  // overwriting the selection to restore when the reader switches back.
  // Opened without a file, the review goes on at the first one still to be read.
  const selected = allFiles.find(file => file.path === selectedPath)
    ?? (selectedPath == null ? files.find((file) => !isViewed(file)) : undefined) ?? files[0] ?? null;
  const index = selected ? files.indexOf(selected) : -1;
  return {
    ...list,
    selected,
    next: index >= 0 ? (files[index + 1] ?? null) : null,
  };
}

/** The files to list after the filters, and which one is open. */
export function selectFiles(...[changes, threads, selectedPath, filter, isViewed, facts]: Parameters<typeof listFiles>) {
  return pickFile(listFiles(changes, threads, selectedPath, filter, isViewed, facts), selectedPath, isViewed);
}

/**
 * `selectFiles`, worked out again only when an input changes. The list is
 * sorted without the open file unless the filter keeps that file in it, so
 * stepping through a long list does not sort it each time.
 */
export function useSelectedFiles(
  changes: PullRequestChanges | undefined,
  threads: PrThread[],
  selectedPath: string | null,
  filter: FileFilter,
  isViewed: (file: PrChangedFile) => boolean,
  since: ReadonlySet<string> | undefined,
  stats: ReadonlyMap<string, DiffStats>,
) {
  const keptPath = filter.status !== "All" && isSorted(filter) ? selectedPath : null;
  const listed = useMemo(
    () => listFiles(changes, threads, keptPath, filter, isViewed, { since, stats }),
    [changes, threads, keptPath, filter, isViewed, since, stats],
  );
  return useMemo(() => pickFile(listed, selectedPath, isViewed), [listed, selectedPath, isViewed]);
}
