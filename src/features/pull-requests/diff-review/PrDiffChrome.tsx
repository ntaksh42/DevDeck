import { Fragment, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import type { UseMutationResult } from "@tanstack/react-query";
import {
  prLocator,
  type PullRequestReview,
  type ReviewPullRequestSummary,
  type SubmitPullRequestVoteInput,
} from "@/lib/azdoCommands";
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
    <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
      Your vote
      <select
        value={String(myVote)}
        disabled={voteMutation.isPending}
        onChange={(event) =>
          voteMutation.mutate({
            ...prLocator(pr),
            vote: Number(event.target.value) as SubmitPullRequestVoteInput["vote"],
          })
        }
        className="h-7 rounded-md border border-input bg-field px-1.5 text-sm text-foreground"
      >
        {VOTES.map((option) => (
          <option key={option.vote} value={option.vote}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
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

const SHORTCUTS: { keys: string[]; label: string; wide?: boolean }[] = [
  { keys: ["J", "K"], label: "File" },
  { keys: ["F12"], label: "Definition", wide: true },
  { keys: ["Shift+F12"], label: "Callers", wide: true },
  { keys: ["Ctrl+P"], label: "Go to file" },
  { keys: ["Ctrl+Shift+F"], label: "Search PR", wide: true },
  { keys: ["/"], label: "Filter" },
  { keys: ["N", "P"], label: "Change" },
  { keys: ["Shift+N", "Shift+P"], label: "Comment" },
  { keys: ["R"], label: "Reply", wide: true },
  { keys: ["↑", "↓"], label: "Line", wide: true },
  { keys: ["]"], label: "Next unviewed", wide: true },
  { keys: ["V", "Shift+V"], label: "Viewed" },
  { keys: ["C"], label: "New comment" },
  { keys: ["L"], label: "Copy link", wide: true },
  { keys: ["E"], label: "Expand +20", wide: true },
  { keys: ["S"], label: "Split" },
  { keys: ["F"], label: "Full file" },
  { keys: ["\\"], label: "File list", wide: true },
  { keys: ["W"], label: "Whitespace", wide: true },
  { keys: ["O"], label: "Open in web", wide: true },
];

export function PrDiffHeader({
  pr,
  review,
  voteMutation,
  pendingCount = 0,
  onSubmitReview,
  onClose,
}: {
  pr: ReviewPullRequestSummary;
  review: PullRequestReview | undefined;
  voteMutation: UseMutationResult<unknown, unknown, SubmitPullRequestVoteInput>;
  /** Comments kept until the review is sent. */
  pendingCount?: number;
  onSubmitReview?: () => void;
  onClose: () => void;
}) {
  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border bg-card px-3 text-sm">
      <button
        type="button"
        onClick={onClose}
        className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-muted-foreground hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Back <kbd className="ml-1 rounded-sm border border-border bg-muted px-1 font-mono text-2xs">Esc Esc</kbd>
      </button>
      <span className="font-mono text-link">#{pr.pullRequestId}</span>
      <h1 className="min-w-0 flex-1 truncate font-semibold">{pr.title}</h1>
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

/** One line of key hints; the less used ones show only on wide windows (all are in the app's Help). */
export function PrDiffShortcutBar({ unresolved }: { unresolved: number }) {
  return (
    <footer className="flex h-8 shrink-0 items-center gap-x-3.5 overflow-hidden whitespace-nowrap border-t border-border bg-card px-3 text-xs text-muted-foreground">
      {SHORTCUTS.map((shortcut) => (
        <span key={shortcut.label} className={shortcut.wide ? "hidden 2xl:inline" : undefined}>
          {shortcut.keys.map((key) => (
            <Fragment key={key}>
              <Kbd>{key}</Kbd>{" "}
            </Fragment>
          ))}
          {shortcut.label}
        </span>
      ))}
      <span className="flex-1" />
      <span className="shrink-0">
        {unresolved} active {unresolved === 1 ? "comment" : "comments"}
      </span>
    </footer>
  );
}
