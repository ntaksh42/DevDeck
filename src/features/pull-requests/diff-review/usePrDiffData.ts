import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getPullRequestFileDiff,
  getPullRequestReview,
  listPullRequestChanges,
  listPullRequestChangesForRange,
  listPullRequestChangesSince,
  listPullRequestCommits,
  listPullRequestIterations,
  prLocator,
  type PrChangedFile,
  type PrFileDiff,
  type PullRequestChanges,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { commitSeenBefore } from "@/lib/lastSeen";
import { reviewTriageKey } from "../myReviewsHelpers";
import { buildFileTree, orderedFiles } from "./fileTree";
import { filterFiles, type FileFilter } from "./fileFilter";
import { fileCounts } from "./useDiffModel";
import { diffRangeKey, type DiffRange } from "./PrDiffRangeSelect";

export type FileDiffStat = { added: number; removed: number };

function fileDiffQueryKey(
  pr: ReviewPullRequestSummary,
  changes: PullRequestChanges | undefined,
  file: PrChangedFile | null,
) {
  return [
    "prFileDiff",
    pr.organizationId,
    pr.repositoryId,
    pr.pullRequestId,
    file?.path,
    changes?.baseCommitId,
    changes?.targetCommitId,
  ] as const;
}

export function fileDiffQuery(
  pr: ReviewPullRequestSummary,
  changes: PullRequestChanges | undefined,
  file: PrChangedFile | null,
) {
  return {
    queryKey: fileDiffQueryKey(pr, changes, file),
    queryFn: () =>
      getPullRequestFileDiff({
        ...prLocator(pr),
        filePath: file?.path ?? "",
        originalPath: file?.originalPath ?? null,
        changeType: file?.changeType ?? "edit",
        baseCommitId: changes?.baseCommitId,
        targetCommitId: changes?.targetCommitId,
      }),
    // Both sides are fixed by their commit ids, so a fetched diff never goes stale.
    staleTime: Infinity,
    retry: false,
  } as const;
}

/**
 * Everything the file review reads. The changed-file and review queries share
 * their keys with the PR preview, so opening the review costs no extra request
 * when the preview already loaded them.
 */
export function usePrDiffData(
  pr: ReviewPullRequestSummary,
  selected: PrChangedFile | null,
  next: PrChangedFile | null,
  range: DiffRange = { kind: "all" },
  ignoreWhitespace = false,
) {
  const queryClient = useQueryClient();
  const rangeId = diffRangeKey(range);

  const changesQuery = useQuery({
    queryKey:
      range.kind === "all"
        ? ["pullRequestChanges", pr.organizationId, pr.repositoryId, pr.pullRequestId]
        : ["pullRequestChangesRange", pr.organizationId, pr.repositoryId, pr.pullRequestId, rangeId],
    queryFn: () =>
      range.kind === "all"
        ? listPullRequestChanges(prLocator(pr))
        : listPullRequestChangesForRange({
            ...prLocator(pr),
            ...(range.kind === "iteration"
              ? { iterationId: range.iterationId, compareTo: range.compareTo }
              : { commitId: range.commitId }),
          }),
    staleTime: 5 * 60_000,
    retry: false,
  });

  const iterationsQuery = useQuery({
    queryKey: ["pullRequestIterations", pr.organizationId, pr.repositoryId, pr.pullRequestId],
    queryFn: () => listPullRequestIterations(prLocator(pr)),
    staleTime: 5 * 60_000,
    retry: false,
  });

  const commitsQuery = useQuery({
    queryKey: ["pullRequestCommits", pr.organizationId, pr.repositoryId, pr.pullRequestId],
    queryFn: () => listPullRequestCommits(prLocator(pr)),
    staleTime: 5 * 60_000,
    retry: false,
  });

  const previousCommit = commitSeenBefore(reviewTriageKey(pr), pr.sourceCommitId);
  const sinceQuery = useQuery({
    queryKey: [
      "pullRequestChangesSince",
      pr.organizationId,
      pr.repositoryId,
      pr.pullRequestId,
      previousCommit,
      pr.sourceCommitId,
    ],
    queryFn: () => listPullRequestChangesSince({ ...prLocator(pr), previousCommitId: previousCommit ?? "" }),
    enabled: !!previousCommit,
    staleTime: Infinity,
    retry: false,
  });

  const reviewQuery = useQuery({
    queryKey: ["prReview", pr.organizationId, pr.repositoryId, pr.pullRequestId],
    queryFn: () => getPullRequestReview(prLocator(pr)),
  });

  const changes = changesQuery.data;
  const diffQuery = useQuery({ ...fileDiffQuery(pr, changes, selected), enabled: !!changes && !!selected });

  // Track a small counter that ticks when cached diffs arrive so file-list +/- stats update.
  const [statsTick, setStatsTick] = useState(0);

  // Fetch the next file while this one is read, so J shows it at once.
  useEffect(() => {
    if (!changes || !next) return;
    void queryClient.prefetchQuery(fileDiffQuery(pr, changes, next)).then(() => setStatsTick((t) => t + 1));
  }, [changes, next, pr, queryClient]);

  // Warm the first few files in the background so the file list shows +/- stats quickly.
  useEffect(() => {
    if (!changes || changes.files.length === 0) return;
    const warm = changes.files.slice(0, 8);
    void Promise.all(warm.map((file) => queryClient.prefetchQuery(fileDiffQuery(pr, changes, file)))).then(
      () => setStatsTick((t) => t + 1),
    );
  }, [changes, pr, queryClient]);

  const fileStats = useMemo(() => {
    void statsTick;
    const map = new Map<string, FileDiffStat>();
    if (!changes) return map;
    for (const file of changes.files) {
      const cached = queryClient.getQueryData<PrFileDiff>(fileDiffQueryKey(pr, changes, file));
      if (!cached || cached.baseUnavailableReason || cached.targetUnavailableReason) continue;
      map.set(file.path, fileCounts(cached, ignoreWhitespace));
    }
    return map;
  }, [changes, pr, queryClient, ignoreWhitespace, statsTick, diffQuery.data]);

  const sincePaths = useMemo(() => {
    const files = changes?.files ?? [];
    const inPr = new Set(files.map((file) => file.path));
    // A merge from the target branch brings in files that are not in the PR.
    return new Set((sinceQuery.data?.files ?? []).map((file) => file.path).filter((path) => inPr.has(path)));
  }, [changes, sinceQuery.data]);

  return {
    changesQuery,
    iterationsQuery,
    commitsQuery,
    reviewQuery,
    diffQuery,
    fileStats,
    sincePaths,
    hasPreviousReview: !!previousCommit,
  };
}

/** The files to list (after the since-last-review and file filters) and which one is open. */
export function useFileSelection(
  pr: ReviewPullRequestSummary,
  selectedPath: string | null,
  sinceOnly: boolean,
  filter: FileFilter,
  range: DiffRange,
) {
  const { changesQuery, reviewQuery, sincePaths } = usePrDiffData(pr, null, null, range);
  const allFiles = changesQuery.data?.files ?? [];
  const since =
    range.kind === "all" && sinceOnly && sincePaths.size > 0
      ? allFiles.filter((file) => sincePaths.has(file.path))
      : allFiles;
  const listed = filterFiles(since, filter, reviewQuery.data?.threads ?? []);
  const tree = buildFileTree(listed);
  const ordered = orderedFiles(tree);
  const index = selectedPath ? ordered.findIndex((file) => file.path === selectedPath) : -1;
  const inAll = selectedPath ? allFiles.find((file) => file.path === selectedPath) : undefined;
  const selected = index >= 0 ? ordered[index] : (inAll ?? ordered[0] ?? allFiles[0] ?? null);
  const effectiveIndex = selected ? ordered.findIndex((file) => file.path === selected.path) : -1;
  const next = effectiveIndex >= 0 ? (ordered[effectiveIndex + 1] ?? null) : null;
  return [selected, next, allFiles, tree, listed.length] as const;
}
