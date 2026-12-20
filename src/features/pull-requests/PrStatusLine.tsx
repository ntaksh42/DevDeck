import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  commandErrorMessage,
  listPullRequestChanges,
  listPullRequestChangesSince,
  prLocator,
  type PrThread,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { commitSeenBefore } from "@/lib/lastSeen";
import { reviewTriageKey } from "./myReviewsHelpers";
import { openPrDiffReview } from "./diff-review/openPrDiffReview";

const BUTTON =
  "inline-flex h-6 items-center gap-1 rounded-md border border-input bg-field px-2 text-2xs font-medium text-foreground hover:bg-accent focus:outline-none focus:ring-2 focus:ring-ring";

/**
 * Where the PR stands in one row: changed files and comment counts. The file
 * list lives in the file review; comments open below on demand (`M`).
 */
export function PrStatusLine({
  pr,
  threads,
  children,
}: {
  pr: ReviewPullRequestSummary;
  threads: PrThread[];
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Stays mounted once opened, so closing keeps an unsent comment.
  const [opened, setOpened] = useState(false);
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
  const since = (sinceQuery.data?.files ?? []).filter((file) => inPr.size === 0 || inPr.has(file.path));

  const unresolved = threads.filter((thread) => !thread.isResolved).length;

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1.5 text-xs text-muted-foreground">
        {files.length > 0 ? <span>{`${files.length} ${files.length === 1 ? "file" : "files"}`}</span> : null}
        {since.length > 0 ? (
          <span className="font-medium text-info">{`${since.length} changed since your last view`}</span>
        ) : null}
        {files.length > 0 ? (
          <button
            type="button"
            onClick={() => openPrDiffReview(pr, since[0]?.path)}
            title="Review the changed files (V in My Reviews)"
            className={BUTTON}
          >
            Review files <kbd className="font-mono text-muted-foreground">V</kbd>
          </button>
        ) : null}
        <button
          type="button"
          aria-expanded={open}
          data-pr-comments-toggle="true"
          onClick={() => {
            setOpen((value) => !value);
            setOpened(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") event.stopPropagation();
          }}
          title="Show or hide the comments (M)"
          className={`${BUTTON} ml-auto`}
        >
          {threads.length === 0 ? "No comments" : `${unresolved} unresolved / ${threads.length} comments`}
          <kbd className="font-mono text-muted-foreground">M</kbd>
        </button>
      </div>
      {previousCommit && sinceQuery.isError ? (
        <p className="px-3 py-1 text-2xs text-muted-foreground">
          Could not compare with your last view: {commandErrorMessage(sinceQuery.error)}
        </p>
      ) : null}
      {opened ? <div hidden={!open}>{children}</div> : null}
    </>
  );
}
