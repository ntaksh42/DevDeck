import type { ReactNode } from "react";
import type { UseMutationResult } from "@tanstack/react-query";
import {
  prLocator,
  type PullRequestReview,
  type ReviewPullRequestSummary,
  type SubmitPullRequestVoteInput,
} from "@/lib/azdoCommands";
import { openExternalUrl } from "@/lib/openExternal";

const VOTES: { vote: SubmitPullRequestVoteInput["vote"]; label: string }[] = [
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

export function PrDiffShortcutBar({ unresolved }: { unresolved: number }) {
  return (
    <footer className="flex min-h-8 shrink-0 flex-wrap items-center gap-x-4 gap-y-0.5 border-t border-border bg-card px-3 py-1 text-xs text-muted-foreground">
      <span>
        <Kbd>J</Kbd> <Kbd>K</Kbd> File
      </span>
      <span>
        <Kbd>Ctrl+P</Kbd> Go to file
      </span>
      <span>
        <Kbd>/</Kbd> Filter
      </span>
      <span>
        <Kbd>N</Kbd> <Kbd>P</Kbd> Change
      </span>
      <span>
        <Kbd>Shift+N</Kbd> <Kbd>Shift+P</Kbd> Comment
      </span>
      <span>
        <Kbd>↑</Kbd> <Kbd>↓</Kbd> Line
      </span>
      <span>
        <Kbd>]</Kbd> Next unviewed
      </span>
      <span>
        <Kbd>V</Kbd> Viewed
      </span>
      <span>
        <Kbd>C</Kbd> New comment
      </span>
      <span>
        <Kbd>F</Kbd> Full file
      </span>
      <span>
        <Kbd>W</Kbd> Ignore whitespace
      </span>
      <span>
        <Kbd>O</Kbd> Open in web
      </span>
      <span className="flex-1" />
      <span>{unresolved} active {unresolved === 1 ? "comment" : "comments"}</span>
    </footer>
  );
}
