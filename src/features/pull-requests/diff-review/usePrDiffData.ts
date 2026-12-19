import { useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getPullRequestFileDiff,
  getPullRequestReview,
  listPullRequestChanges,
  listPullRequestChangesSince,
  prLocator,
  type PrChangedFile,
  type PullRequestChanges,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { commitSeenBefore } from "@/lib/lastSeen";
import { reviewTriageKey } from "../myReviewsHelpers";

function fileDiffQuery(pr: ReviewPullRequestSummary, changes: PullRequestChanges | undefined, file: PrChangedFile | null) {
  return {
    queryKey: [
      "prFileDiff",
      pr.organizationId,
      pr.repositoryId,
      pr.pullRequestId,
      file?.path,
      changes?.baseCommitId,
      changes?.targetCommitId,
    ],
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
export function usePrDiffData(pr: ReviewPullRequestSummary, selected: PrChangedFile | null, next: PrChangedFile | null) {
  const queryClient = useQueryClient();
  const changesQuery = useQuery({
    queryKey: ["pullRequestChanges", pr.organizationId, pr.repositoryId, pr.pullRequestId],
    queryFn: () => listPullRequestChanges(prLocator(pr)),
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

  // Fetch the next file while this one is read, so J shows it at once.
  useEffect(() => {
    if (!changes || !next) return;
    void queryClient.prefetchQuery(fileDiffQuery(pr, changes, next));
  }, [changes, next, pr, queryClient]);

  const sincePaths = useMemo(() => {
    const files = changes?.files ?? [];
    const inPr = new Set(files.map((file) => file.path));
    // A merge from the target branch brings in files that are not in the PR.
    return new Set((sinceQuery.data?.files ?? []).map((file) => file.path).filter((path) => inPr.has(path)));
  }, [changes, sinceQuery.data]);

  return { changesQuery, reviewQuery, diffQuery, sincePaths, hasPreviousReview: !!previousCommit };
}
