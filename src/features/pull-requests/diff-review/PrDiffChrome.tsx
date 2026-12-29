import type { ReactNode } from "react";
import { formatPrNumber } from "@/lib/prNumber";
import { ArrowLeft, ExternalLink } from "lucide-react";
import type { PullRequestReview, ReviewPullRequestSummary, SubmitPullRequestVoteInput } from "@/lib/azdoCommands";
import { openExternalUrl } from "@/lib/openExternal";

export const VOTES: { vote: SubmitPullRequestVoteInput["vote"]; label: string }[] = [
  { vote: 0, label: "No vote" },
  { vote: 10, label: "Approve" },
  { vote: 5, label: "Approve with suggestions" },
  { vote: -5, label: "Wait for author" },
  { vote: -10, label: "Reject" },
];

export function ToggleButton({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`inline-flex h-7 items-center rounded-md border px-2.5 text-sm ${
        pressed ? "border-primary bg-primary/15 font-medium text-link" : "border-input bg-field hover:bg-accent"
      }`}
    >
      {children}
    </button>
  );
}

const voteLabel = (vote: number) => VOTES.find((option) => option.vote === vote)?.label ?? "No vote";

/** The signed-in user's vote on the pull request, as a label. */
export function myVoteLabel(pr: ReviewPullRequestSummary, review: PullRequestReview | undefined): string {
  return voteLabel(review?.reviewers.find((reviewer) => reviewer.isMe)?.vote ?? pr.myVote ?? 0);
}

const UNAVAILABLE: Record<string, string> = {
  binary: "This is a binary file, so there is no text diff.",
  tooLarge: "This file is too large to show here.",
  missing: "This file is not in this version of the pull request.",
};

export function UnavailableNotice({ reason, url, passive = false }: { reason: string; url: string | null; /** Not the file the O key opens. */ passive?: boolean }) {
  return (
    <div className="flex flex-col items-start gap-2 p-4 text-sm">
      <p className="text-muted-foreground">{UNAVAILABLE[reason] ?? "The diff is not available."}</p>
      {url ? (
        <button
          type="button"
          onClick={() => void openExternalUrl(url)}
          className="h-7 rounded-md border border-input bg-field px-2.5 text-sm hover:bg-accent"
        >
          Open in Azure DevOps{passive ? "" : " (O)"}
        </button>
      ) : null}
    </div>
  );
}

/** The one row above the files; it wraps when the window is too narrow for everything. */
export function PrDiffHeader({
  pr,
  review,
  pendingCount = 0,
  hasOverlay = false,
  onSubmitReview,
  onClose,
  votes,
  children,
}: {
  pr: ReviewPullRequestSummary;
  review: PullRequestReview | undefined;
  /** Comments kept until the review is sent. */
  pendingCount?: number;
  /** True when a side panel, composer, or search bar will consume the first Esc. */
  hasOverlay?: boolean;
  onSubmitReview?: () => void;
  onClose: () => void;
  /** What the reviewers voted (PrDiffVotes). */
  votes?: ReactNode;
  /** The view settings and progress (PrDiffToolbar). */
  children?: ReactNode;
}) {
  const escTitle = hasOverlay
    ? "Press Esc to close the open panel/bar, then press Esc twice to leave the review"
    : "Press Esc twice to leave the review";
  return (
    <header className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 max-xl:gap-x-1 border-b border-border bg-card px-3 py-1 text-sm">
      <button
        type="button"
        onClick={onClose}
        title={escTitle}
        className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-muted-foreground hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Back
      </button>
      {pr.webUrl ? (
        <button type="button" className="inline-flex items-center gap-1 font-mono text-link hover:underline"
          title="Open pull request in browser" aria-label={`Open PR !${pr.pullRequestId} in browser`}
          onClick={() => void openExternalUrl(pr.webUrl!)}>
          {formatPrNumber(pr.pullRequestId)} <ExternalLink className="h-3.5 w-3.5" aria-hidden />
        </button>
      ) : <span className="font-mono">{formatPrNumber(pr.pullRequestId)}</span>}
      <h1 className="min-w-0 flex-1 basis-24 truncate font-semibold" title={pr.title}>{pr.title}</h1>
      {votes}
      {children}
      {onSubmitReview ? (
        <button
          type="button"
          onClick={onSubmitReview}
          title="Your vote · send it with the pending comments (Alt+S)"
          className="h-7 shrink-0 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Submit review{pendingCount > 0 ? ` (${pendingCount})` : ""}
          <span className="font-normal"> · {myVoteLabel(pr, review)}</span>
        </button>
      ) : null}
    </header>
  );
}
