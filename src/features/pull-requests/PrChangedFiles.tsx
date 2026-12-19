import { useQuery } from "@tanstack/react-query";
import {
  commandErrorMessage,
  listPullRequestChanges,
  listPullRequestChangesSince,
  prLocator,
  type PrChangedFile,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { commitSeenBefore } from "@/lib/lastSeen";
import { PREVIEW_TEXT_INSET } from "@/components/PreviewBand";
import { PrPreviewSection } from "./PrPreviewSection";
import { reviewTriageKey } from "./myReviewsHelpers";

function FileList({ files }: { files: PrChangedFile[] }) {
  return (
    <ul className={`max-h-40 space-y-0.5 overflow-y-auto pb-2 font-mono text-2xs ${PREVIEW_TEXT_INSET}`}>
      {files.map((file) => (
        <li key={file.path} className="flex items-center gap-1.5 truncate" title={file.path}>
          <span className="w-4 shrink-0 font-semibold uppercase text-muted-foreground">
            {file.changeType.slice(0, 1)}
          </span>
          <span className="min-w-0 truncate text-foreground">{file.path}</span>
        </li>
      ))}
    </ul>
  );
}

/** The files pushed since the user last looked at this PR, then all of them. */
export function PrChangedFiles({ pr }: { pr: ReviewPullRequestSummary }) {
  const previousCommit = commitSeenBefore(reviewTriageKey(pr), pr.sourceCommitId);
  const changesQuery = useQuery({
    queryKey: ["pullRequestChanges", pr.organizationId, pr.repositoryId, pr.pullRequestId],
    queryFn: () => listPullRequestChanges(prLocator(pr)),
    staleTime: 5 * 60_000,
    retry: false,
  });
  // Asked for only when there was a push, so most PRs cost no extra request.
  const sinceQuery = useQuery({
    queryKey: [
      "pullRequestChangesSince",
      pr.organizationId,
      pr.repositoryId,
      pr.pullRequestId,
      previousCommit,
      pr.sourceCommitId,
    ],
    queryFn: () =>
      listPullRequestChangesSince({ ...prLocator(pr), previousCommitId: previousCommit ?? "" }),
    enabled: !!previousCommit,
    staleTime: Infinity,
    retry: false,
  });
  const files = changesQuery.data?.files ?? [];
  // A merge from the target branch brings in files that are not part of the PR.
  const inPr = new Set(files.map((file) => file.path));
  const since = (sinceQuery.data?.files ?? []).filter((file) => inPr.size === 0 || inPr.has(file.path));

  return (
    <>
      {previousCommit && sinceQuery.isError ? (
        <p className="px-3 py-1 text-2xs text-muted-foreground">
          Could not compare with your last view: {commandErrorMessage(sinceQuery.error)}
        </p>
      ) : null}
      {since.length > 0 ? (
        <PrPreviewSection
          title={`Changed since your last view (${since.length})`}
          collapseId="changedSinceView"
          className="px-2"
        >
          <FileList files={since} />
        </PrPreviewSection>
      ) : null}
      {files.length > 0 ? (
        <PrPreviewSection
          title={`Changed files (${files.length})`}
          collapseId="changedFiles"
          defaultCollapsed
          className="px-2"
        >
          <FileList files={files} />
        </PrPreviewSection>
      ) : null}
    </>
  );
}
