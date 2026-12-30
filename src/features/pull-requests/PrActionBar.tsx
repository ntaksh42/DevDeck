import { Loader2 } from "lucide-react";
import { ShortcutHint } from "@/components/ShortcutHint";
import { revealCommentPanel } from "@/lib/utils";
import { PrOverflowMenu } from "./PrOverflowMenu";
import { notify, PR_ACTION_BUTTON as BUTTON, PrVoteButtons, VOTES, WIDE_ONLY, type VoteValue } from "./PrVoteButtons";

const NOT_READY = "Open the Conversation tab and wait for the pull request to load.";

function clickAction(root: ParentNode, key: string): boolean {
  const button = root.querySelector<HTMLButtonElement>(`[data-pr-action="${key}"]`);
  if (!button) return false;
  if (button.disabled) notify(button.title);
  else button.click();
  return true;
}

/** Runs the bar's button for a key pressed in the preview; false when the key is not one of them. */
export function handlePrActionKey(event: React.KeyboardEvent<HTMLElement>): boolean {
  // Menus, the status list of a comment and the confirmation bubble their keys through the preview.
  if (event.defaultPrevented || (event.target as Element).closest('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"]')) return false;
  const key = event.key.toUpperCase();
  const isVote = !event.shiftKey && (key === "0" || VOTES.some((option) => option.key === key));
  if (!isVote && !(event.shiftKey && key === "C")) return false;
  event.preventDefault();
  const pane = event.currentTarget;
  if (!event.repeat && !clickAction(pane, isVote ? key : "complete")) {
    // Reset is the only button the bar can be without.
    notify(pane.querySelector<HTMLElement>("[data-no-reset]")?.dataset.noReset ?? NOT_READY);
  }
  return true;
}

/** Shift+C in a pull request list: asks to complete the pull request in its preview. */
export function requestCompleteInPreview(): void {
  const open = () => [...document.querySelectorAll("[data-review-preview]")].some((pane) => clickAction(pane, "complete")) || notify(NOT_READY);
  if (!revealCommentPanel("review", open)) open();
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
  // GitHub cannot clear a review vote.
  const canReset = myVote !== 0 && menu.supportsAzureActions !== false;

  return (
    <div className="shrink-0 border-b border-border [container-type:inline-size]">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-2 py-1 text-xs">
        <PrVoteButtons myVote={myVote} voting={voting} blocked={blocked} canReset={canReset} onVote={onVote} />
        <div className="ml-auto flex items-center gap-1.5">
          {updating ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-hidden="true" /> : null}
          <button
            type="button"
            data-pr-action="complete"
            aria-label="Complete"
            disabled={!!blocked || updating}
            title={blocked ?? (updating ? "The last change is still being saved." : "Complete (Shift+C)")}
            onClick={onComplete}
            className={`${BUTTON} border-success/30 bg-success/10 text-success hover:bg-success/20`}
          >
            Complete
            <span className={canReset ? WIDE_ONLY : "inline-flex"}><ShortcutHint>Shift+C</ShortcutHint></span>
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
