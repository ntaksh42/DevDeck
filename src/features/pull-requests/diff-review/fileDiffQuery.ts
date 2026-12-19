import {
  getPullRequestFileDiff,
  prLocator,
  type PrChangedFile,
  type PullRequestChanges,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";

export function fileDiffQueryKey(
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

/** One file as it was at a commit, read through the same cache as the diffs. */
export function fileAtCommitQuery(pr: ReviewPullRequestSummary, commitId: string, path: string) {
  const file: PrChangedFile = { path, originalPath: null, changeType: "add", contentId: null, changeTrackingId: null };
  return fileDiffQuery(
    pr,
    { baseCommitId: null, targetCommitId: commitId, iterationId: null, compareTo: null, files: [file] },
    file,
  );
}
