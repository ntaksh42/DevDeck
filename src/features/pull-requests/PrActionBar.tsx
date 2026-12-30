import { Loader2, RotateCcw } from "lucide-react";
import { ShortcutHint } from "@/components/ShortcutHint";
import { focusPrimaryPreview, revealCommentPanel } from "@/lib/utils";
import { PrOverflowMenu } from "./PrOverflowMenu";
import { VOTE_BUTTON_ACTIVE_CLASSES, VOTE_ICONS, voteTone } from "./voteVisual";

export type VoteValue = -10 | -5 | 0 | 5 | 10;

const VOTES: { vote: VoteValue; label: string; title: string; key: string }[] = [
  { vote: 10, label: "Approve", title: "Approve", key: "A" },
  { vote: 5, label: "Suggest", title: "Approve with suggestions", key: "S" },
  { vote: -5, label: "Wait", title: "Wait for author", key: "W" },
  { vote: -10, label: "Reject", title: "Reject", key: "X" },
];

const BUTTON =
  "inline-flex h-7 items-center gap-1 whitespace-nowrap rounded border px-1.5 font-medium focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

// Reset takes room once there is a vote; these give it back so the bar stays one row.
const WIDE_ONLY = "hidden [@container(min-width:40rem)]:inline-flex";

function clickAction(root: ParentNode, key: string): boolean {
  const button = root.querySelector<HTMLButtonElement>(`[data-pr-action="${key}"]`);
  button?.click();
  return !!button;
}

/** Runs the bar's button for a key pressed in the preview; false when the key is not one of them. */
export function handlePrActionKey(event: React.KeyboardEvent<HTMLElement>): boolean {
  // The ⋯ menu and the confirmation bubble their keys through the preview.
  if (event.defaultPrevented || (event.target as Element).closest('[role="menu"], [role="dialog"], [role="alertdialog"]')) return false;
  const key = event.key.toUpperCase();
  const isVote = !event.shiftKey && (key === "0" || VOTES.some((option) => option.key === key));
  if (!isVote && !(event.shiftKey && key === "C")) return false;
  event.preventDefault();
  if (!event.repeat) clickAction(event.currentTarget, isVote ? key : "complete");
  return true;
}

/** Shift+C in a pull request list: asks to complete the pull request in its preview. */
export function requestCompleteInPreview(): boolean {
  const open = () => [...document.querySelectorAll("[data-review-preview]")].some((pane) => clickAction(pane, "complete"));
  return revealCommentPanel("review", open) || open();
}

/** Vote buttons on the left, Complete and the ⋯ menu on the right. */
export function PrActionBar({
  myVote,
  voting,
  closedAs,
  readOnly,
  updating,
  onVote,
  onComplete,
  menu,
}: {
  myVote: number;
  voting: boolean;
  /** "completed" / "abandoned"; undefined while the pull request is open. */
  closedAs?: string;
  readOnly: boolean;
  updating: boolean;
  onVote: (vote: VoteValue) => void;
  onComplete: () => void;
  menu: Omit<React.ComponentProps<typeof PrOverflowMenu>, "readOnly" | "pending" | "isAbandoned" | "canComplete">;
}) {
  const blocked = readOnly
    ? "Read-only validation mode is enabled"
    : closedAs ? `Pull request is ${closedAs}` : undefined;
  // Not `disabled` while saving: that would take the focus off the button.
  const vote = (value: VoteValue) => {
    if (!voting) onVote(value);
  };

  return (
    <div className="shrink-0 border-b border-border [container-type:inline-size]">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-2 py-1 text-xs">
        <div role="group" aria-label="Your vote" className="flex flex-wrap items-center gap-1">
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
                className={`${BUTTON} ${active ? VOTE_BUTTON_ACTIVE_CLASSES[voteTone(option.vote)] : "border-border bg-card text-foreground hover:bg-secondary"}`}
              >
                {active ? <Icon className="h-3 w-3" strokeWidth={2.75} aria-hidden="true" /> : null}
                {option.label}
                <ShortcutHint>{option.key}</ShortcutHint>
              </button>
            );
          })}
          {myVote !== 0 ? (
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
              className={`${BUTTON} border-transparent text-muted-foreground hover:bg-secondary hover:text-foreground`}
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span className={WIDE_ONLY}>Reset</span>
              <ShortcutHint>0</ShortcutHint>
            </button>
          ) : null}
          {voting ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-hidden="true" /> : null}
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          {updating ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-hidden="true" /> : null}
          <button
            type="button"
            data-pr-action="complete"
            aria-label="Complete"
            disabled={!!blocked || updating}
            title={blocked ?? "Complete (Shift+C)"}
            onClick={onComplete}
            className={`${BUTTON} border-success/30 bg-success/10 text-success hover:bg-success/20`}
          >
            Complete
            <span className={myVote !== 0 ? WIDE_ONLY : "inline-flex"}><ShortcutHint>Shift+C</ShortcutHint></span>
          </button>
          <PrOverflowMenu
            {...menu}
            isAbandoned={closedAs === "abandoned"}
            canComplete={!closedAs}
            readOnly={readOnly}
            pending={updating}
          />
        </div>
      </div>
    </div>
  );
}
