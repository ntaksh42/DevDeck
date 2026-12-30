import { Loader2, RotateCcw } from "lucide-react";
import { ShortcutHint } from "@/components/ShortcutHint";
import { NOTICE_TOAST_MS, pushToast } from "@/lib/toast";
import { focusPrimaryPreview } from "@/lib/utils";
import { VOTE_BUTTON_ACTIVE_CLASSES, VOTE_ICONS, voteTone } from "./voteVisual";

export type VoteValue = -10 | -5 | 0 | 5 | 10;

export const VOTES: { vote: VoteValue; label: string; title: string; key: string }[] = [
  { vote: 10, label: "Approve", title: "Approve", key: "A" },
  { vote: 5, label: "Suggest", title: "Approve with suggestions", key: "S" },
  { vote: -5, label: "Wait", title: "Wait for author", key: "W" },
  { vote: -10, label: "Reject", title: "Reject", key: "X" },
];

export const PR_ACTION_BUTTON =
  "inline-flex h-7 items-center gap-1 whitespace-nowrap rounded border px-1.5 font-medium focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

// Reset takes room once there is a vote; these give it back so the bar stays one row.
export const WIDE_ONLY = "hidden [@container(min-width:40rem)]:inline-flex";

export const notify = (message: string) => void pushToast(message, undefined, NOTICE_TOAST_MS);

export const VOTE_SAVING = "The last vote is still being saved. Try again in a moment.";

/** The user's vote on a pull request, one button and key per vote. */
export function PrVoteButtons({ myVote, voting, blocked, canReset, onVote }: {
  myVote: number;
  voting: boolean;
  /** Why voting is not possible now. */
  blocked?: string;
  canReset: boolean;
  onVote: (vote: VoteValue) => void;
}) {
  // Not `disabled` while saving: that would take the focus off the button.
  const vote = (value: VoteValue) => {
    if (voting) notify(VOTE_SAVING);
    else onVote(value);
  };
  return (
    <div
      role="group"
      aria-label="Your vote"
      data-no-reset={myVote === 0 ? "There is no vote to reset." : "GitHub cannot reset a vote."}
      className="flex flex-wrap items-center gap-1"
    >
      {VOTES.map((option) => {
        const active = voteTone(myVote) === voteTone(option.vote);
        const Icon = VOTE_ICONS[voteTone(option.vote)];
        return (
          <button
            key={option.vote}
            type="button"
            data-pr-action={option.key}
            aria-label={option.title}
            aria-pressed={active}
            aria-busy={voting}
            disabled={!!blocked}
            title={blocked ?? `${option.title} (${option.key})`}
            onClick={() => vote(option.vote)}
            className={`${PR_ACTION_BUTTON} ${active ? VOTE_BUTTON_ACTIVE_CLASSES[voteTone(option.vote)] : "border-border bg-card text-foreground hover:bg-secondary"}`}
          >
            {active ? <Icon className="h-3 w-3" strokeWidth={2.75} aria-hidden="true" /> : null}
            {option.label}
            <ShortcutHint>{option.key}</ShortcutHint>
          </button>
        );
      })}
      {canReset ? (
        <button
          type="button"
          data-pr-action="0"
          aria-label="Reset vote"
          disabled={!!blocked}
          title={blocked ?? "Reset vote (0)"}
          onClick={() => {
            vote(0);
            // The button goes away with the vote.
            focusPrimaryPreview();
          }}
          className={`${PR_ACTION_BUTTON} border-transparent text-muted-foreground hover:bg-secondary hover:text-foreground`}
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          <span className={WIDE_ONLY}>Reset</span>
          <ShortcutHint>0</ShortcutHint>
        </button>
      ) : null}
      {voting ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-hidden="true" /> : null}
    </div>
  );
}
