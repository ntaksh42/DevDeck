import { Fragment, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import type { UseMutationResult } from "@tanstack/react-query";
import {
  prLocator,
  type PullRequestReview,
  type ReviewPullRequestSummary,
  type SubmitPullRequestVoteInput,
} from "@/lib/azdoCommands";
import { requestHelp } from "@/lib/helpEvents";
import { openExternalUrl } from "@/lib/openExternal";

export const VOTES: { vote: SubmitPullRequestVoteInput["vote"]; label: string }[] = [
  { vote: 0, label: "No vote" },
  { vote: 10, label: "Approve" },
  { vote: 5, label: "Approve with suggestions" },
  { vote: -5, label: "Wait for author" },
  { vote: -10, label: "Reject" },
];

function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-sm border border-border bg-muted px-1 font-mono text-2xs text-foreground">{children}</kbd>;
}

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

export function PrDiffVoteSelect({
  pr,
  review,
  voteMutation,
}: {
  pr: ReviewPullRequestSummary;
  review: PullRequestReview | undefined;
  voteMutation: UseMutationResult<unknown, unknown, SubmitPullRequestVoteInput>;
}) {
  const myVote = review?.reviewers.find((reviewer) => reviewer.isMe)?.vote ?? pr.myVote ?? 0;
  return (
    <select
      aria-label="Your vote"
      title="Your vote"
      value={String(myVote)}
      disabled={voteMutation.isPending}
      onChange={(event) =>
        voteMutation.mutate({
          ...prLocator(pr),
          vote: Number(event.target.value) as SubmitPullRequestVoteInput["vote"],
        })
      }
      className="h-7 w-32 shrink-0 rounded-md border border-input bg-field px-1.5 text-sm text-foreground"
    >
      {VOTES.map((option) => (
        <option key={option.vote} value={option.vote}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

const UNAVAILABLE: Record<string, string> = {
  binary: "This is a binary file, so there is no text diff.",
  tooLarge: "This file is too large to show here.",
  missing: "This file is not in this version of the pull request.",
};

export function UnavailableNotice({ reason, url }: { reason: string; url: string | null }) {
  return (
    <div className="flex flex-col items-start gap-2 p-4 text-sm">
      <p className="text-muted-foreground">{UNAVAILABLE[reason] ?? "The diff is not available."}</p>
      {url ? (
        <button
          type="button"
          onClick={() => void openExternalUrl(url)}
          className="h-7 rounded-md border border-input bg-field px-2.5 text-sm hover:bg-accent"
        >
          Open in Azure DevOps (O)
        </button>
      ) : null}
    </div>
  );
}

/** Most used first: the bar shows as many as fit. */
const SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ["J", "K"], label: "File" },
  { keys: ["N", "P"], label: "Change" },
  { keys: ["V", "Shift+V"], label: "Viewed" },
  { keys: ["C"], label: "New comment" },
  { keys: ["Shift+N", "Shift+P"], label: "Comment" },
  { keys: ["R"], label: "Reply" },
  { keys: ["Z"], label: "Fold comments" },
  { keys: ["Ctrl+P"], label: "Go to file" },
  { keys: ["/"], label: "Filter" },
  { keys: ["S"], label: "Split" },
  { keys: ["F"], label: "Full file" },
  { keys: ["]"], label: "Next unviewed" },
  { keys: ["Ctrl+Shift+F"], label: "Search PR" },
  { keys: ["F12"], label: "Definition" },
  { keys: ["Shift+F12"], label: "Callers" },
  { keys: ["L"], label: "Copy link" },
  { keys: ["E"], label: "Expand +20" },
  { keys: ["W"], label: "Whitespace" },
  { keys: ["\\"], label: "File list" },
  { keys: ["O"], label: "Open in web" },
  { keys: ["↑", "↓"], label: "Line" },
];

/** The one row above the files; it wraps when the window is too narrow for everything. */
export function PrDiffHeader({
  pr,
  review,
  voteMutation,
  pendingCount = 0,
  hasOverlay = false,
  onSubmitReview,
  onClose,
  children,
}: {
  pr: ReviewPullRequestSummary;
  review: PullRequestReview | undefined;
  voteMutation: UseMutationResult<unknown, unknown, SubmitPullRequestVoteInput>;
  /** Comments kept until the review is sent. */
  pendingCount?: number;
  /** True when a side panel, composer, or search bar will consume the first Esc. */
  hasOverlay?: boolean;
  onSubmitReview?: () => void;
  onClose: () => void;
  /** The view settings and progress (PrDiffToolbar). */
  children?: ReactNode;
}) {
  const escTitle = hasOverlay
    ? "Press Esc to close the open panel/bar, then press Esc twice to leave the review"
    : "Press Esc twice to leave the review";
  return (
    <header className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-border bg-card px-3 py-1 text-sm">
      <button
        type="button"
        onClick={onClose}
        title={escTitle}
        className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-muted-foreground hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Back
      </button>
      <span className="font-mono text-link">#{pr.pullRequestId}</span>
      <h1 className="min-w-0 flex-1 basis-24 truncate font-semibold" title={pr.title}>{pr.title}</h1>
      {children}
      <PrDiffVoteSelect pr={pr} review={review} voteMutation={voteMutation} />
      {onSubmitReview ? (
        <button
          type="button"
          onClick={onSubmitReview}
          title="Send the pending comments and a vote together (Shift+S)"
          className={`h-7 shrink-0 rounded-md border px-2.5 text-sm ${pendingCount > 0 ? "border-primary bg-primary/15 font-medium text-link hover:bg-primary/25" : "border-input bg-field hover:bg-accent"}`}
        >
          Submit review{pendingCount > 0 ? ` (${pendingCount})` : ""}
        </button>
      ) : null}
    </header>
  );
}

/** One line of key hints, as many as fit whole (all are in the app's Help), and the open comment count. */
export function PrDiffShortcutBar({ unresolved }: { unresolved: number }) {
  return (
    <footer className="flex h-8 shrink-0 items-center gap-x-3.5 whitespace-nowrap border-t border-border bg-card px-3 text-xs text-muted-foreground">
      {/* One row high: hints that do not fit wrap out of sight instead of being cut. */}
      <div className="flex h-5 min-w-0 flex-1 flex-wrap items-center gap-x-3.5 overflow-hidden leading-5">
        {SHORTCUTS.map((shortcut) => (
          <span key={shortcut.label} className="h-5">
            {shortcut.keys.map((key) => (
              <Fragment key={key}>
                <Kbd>{key}</Kbd>{" "}
              </Fragment>
            ))}
            {shortcut.label}
          </span>
        ))}
      </div>
      <button
        type="button"
        onClick={() => requestHelp("file-review")}
        className="shrink-0 rounded px-1 hover:bg-accent hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Kbd>?</Kbd> All keys
      </button>
      <span className="shrink-0">
        {unresolved} active {unresolved === 1 ? "comment" : "comments"}
      </span>
    </footer>
  );
}
