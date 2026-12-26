import {
  getPullRequestFileDiff,
  type PrChangedFile,
  type PrLocatorInput,
  type PullRequestChanges,
} from "@/lib/azdoCommands";

/** Coming back to a review within this time reads none of its files again. */
const KEEP_MS = 30 * 60_000;

export function fileDiffQueryKey(
  pr: PrLocatorInput,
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
    file?.changeType,
    file?.originalPath,
  ] as const;
}

export function fileDiffQuery(
  pr: PrLocatorInput,
  changes: PullRequestChanges | undefined,
  file: PrChangedFile | null,
) {
  return {
    queryKey: fileDiffQueryKey(pr, changes, file),
    queryFn: () =>
      getPullRequestFileDiff({
        organizationId: pr.organizationId,
        projectId: pr.projectId,
        repositoryId: pr.repositoryId,
        pullRequestId: pr.pullRequestId,
        filePath: file?.path ?? "",
        originalPath: file?.originalPath ?? null,
        changeType: file?.changeType ?? "edit",
        baseCommitId: changes?.baseCommitId,
        targetCommitId: changes?.targetCommitId,
      }),
    // Both sides are fixed by their commit ids, so a fetched diff never goes stale.
    staleTime: Infinity,
    gcTime: KEEP_MS,
    retry: false,
  } as const;
}

/** One file as it was at a commit, read through the same cache as the diffs. */
export function fileAtCommitQuery(pr: PrLocatorInput, commitId: string, path: string) {
  const file: PrChangedFile = { path, originalPath: null, changeType: "add", contentId: null, changeTrackingId: null };
  return fileDiffQuery(
    pr,
    { baseCommitId: null, targetCommitId: commitId, iterationId: null, compareTo: null, files: [file] },
    file,
  );
}
