import { useEffect } from "react";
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
import { CHANGE_LETTER_CLASS, changeLetter } from "./diff-review/fileTree";
import { openPrDiffReview } from "./diff-review/openPrDiffReview";

/** Each file opens the file review at that file. */
function FileList({ files, onOpen }: { files: PrChangedFile[]; onOpen: (path: string) => void }) {
  return (
    <ul className={`max-h-40 space-y-0.5 overflow-y-auto pb-2 font-mono text-2xs ${PREVIEW_TEXT_INSET}`}>
      {files.map((file) => {
        const change = changeLetter(file.changeType);
        return (
          <li key={file.path} title={`${change.label}: ${file.path}`}>
            <button
              type="button"
              className="flex w-full items-center gap-1.5 truncate rounded-sm text-left hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
              onClick={() => onOpen(file.path)}
            >
              <span
                className={`w-4 shrink-0 font-semibold uppercase ${CHANGE_LETTER_CLASS[change.letter] ?? "text-muted-foreground"}`}
                title={change.label}
              >
                {change.letter}
              </span>
              <span className="min-w-0 truncate text-foreground">{file.path}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function ReviewFilesButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Review the changed files (V in My Reviews)"
      className="inline-flex h-6 items-center gap-1 rounded-md border border-input bg-field px-2 text-2xs font-medium text-foreground hover:bg-accent"
    >
      Review files <kbd className="font-mono text-muted-foreground">V</kbd>
    </button>
  );
}

/** The files pushed since the user last looked at this PR, then all of them. */
export function PrChangedFiles({ pr }: { pr: ReviewPullRequestSummary }) {
  // Warm the review UI while the PR preview is idle. No file contents are fetched.
  useEffect(() => {
    if (typeof requestIdleCallback === "undefined") return;
    const idle = requestIdleCallback(() => {
      void import("./diff-review/PrDiffReview").catch(() => {
        // The lazy import can retry when the user opens the review.
      });
    });
    return () => cancelIdleCallback(idle);
  }, []);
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
  const open = (path?: string) => openPrDiffReview(pr, path);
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
          headerAction={<ReviewFilesButton onClick={() => open(since[0]?.path)} />}
        >
          <FileList files={since} onOpen={open} />
        </PrPreviewSection>
      ) : null}
      {files.length > 0 ? (
        <PrPreviewSection
          title={`Changed files (${files.length})`}
          collapseId="changedFiles"
          defaultCollapsed
          className="px-2"
          headerAction={since.length > 0 ? undefined : <ReviewFilesButton onClick={() => open()} />}
        >
          <FileList files={files} onOpen={open} />
        </PrPreviewSection>
      ) : null}
    </>
  );
}
