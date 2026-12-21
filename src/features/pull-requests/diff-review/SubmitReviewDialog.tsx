import { useRef, useState } from "react";
import { commandErrorMessage, prLocator, type ReviewPullRequestSummary, type SubmitPullRequestVoteInput } from "@/lib/azdoCommands";
import { useFocusTrap } from "@/lib/useFocusTrap";
import type { usePrReviewActions } from "../usePrReviewActions";
import { VOTES } from "./PrDiffChrome";
import { PlaceLabel } from "./ReviewSidePanel";
import type { PendingComment } from "./reviewNotes";

const KEEP = "keep";

/**
 * Sends the pending comments one by one, then the vote. Each comment leaves
 * the list once it is posted, so after a failure only the rest is sent again.
 */
export function SubmitReviewDialog({
  pr,
  pending,
  currentVote,
  actions,
  onPosted,
  onRemove,
  onClose,
}: {
  pr: ReviewPullRequestSummary;
  pending: PendingComment[];
  /** The label of the vote already given. */
  currentVote: string;
  actions: ReturnType<typeof usePrReviewActions>;
  onPosted: (note: PendingComment) => void;
  onRemove: (note: PendingComment) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [vote, setVote] = useState(KEEP);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useFocusTrap(dialogRef);
  const nothing = pending.length === 0 && vote === KEEP;

  async function submit() {
    if (sending || nothing) return;
    setSending(true);
    setError(null);
    let posted = 0;
    try {
      for (const note of pending) {
        await actions.commentMutation.mutateAsync({ ...prLocator(pr), ...note.comment });
        posted += 1;
        onPosted(note);
      }
      if (vote !== KEEP) {
        await actions.voteMutation.mutateAsync({ ...prLocator(pr), vote: Number(vote) as SubmitPullRequestVoteInput["vote"] });
      }
      onClose();
    } catch (failure) {
      const detail = posted < pending.length
        ? "The comments listed above were not sent."
        : posted > 0 ? "The comments were sent, the vote was not." : "The vote was not sent.";
      setError(`${commandErrorMessage(failure)} ${detail}`);
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 pt-[12vh]">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Submit review"
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape" && !sending) {
            event.preventDefault();
            onClose();
          } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            void submit();
          }
        }}
        className="flex max-h-[70vh] w-[min(36rem,90vw)] flex-col rounded-lg border border-border bg-card text-sm shadow-lg"
      >
        <h2 className="border-b border-border px-4 py-2.5 font-semibold">
          Submit review · {pending.length} {pending.length === 1 ? "comment" : "comments"}
        </h2>
        <ul aria-label="Pending comments" className="min-h-0 flex-1 overflow-auto">
          {pending.length === 0 ? <li className="px-4 py-3 text-muted-foreground">No pending comments. Choose a vote to send it alone.</li> : null}
          {pending.map((note) => (
            <li key={note.id} className="flex items-start gap-2 border-b border-border/60 px-4 py-2">
              <div className="min-w-0 flex-1">
                <span className="text-xs text-muted-foreground"><PlaceLabel path={note.filePath} line={note.anchor?.line} /></span>
                <p className="line-clamp-3 whitespace-pre-wrap [overflow-wrap:anywhere]">{note.comment.content}</p>
              </div>
              <button type="button" disabled={sending} onClick={() => onRemove(note)} className="shrink-0 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-destructive disabled:opacity-50">
                Remove
              </button>
            </li>
          ))}
        </ul>
        {error ? <p role="alert" className="border-t border-border px-4 py-2 text-destructive">{error}</p> : null}
        <div className="flex items-center gap-2 border-t border-border px-4 py-2.5">
          <label className="flex items-center gap-1.5">
            Vote
            <select autoFocus value={vote} disabled={sending} onChange={(event) => setVote(event.target.value)} className="h-7 rounded-md border border-input bg-field px-1.5">
              <option value={KEEP}>Keep as is ({currentVote})</option>
              {VOTES.map((option) => <option key={option.vote} value={option.vote}>{option.label}</option>)}
            </select>
          </label>
          <span className="flex-1" />
          <button type="button" disabled={sending} onClick={onClose} className="h-7 rounded-md border border-input bg-field px-2.5 hover:bg-accent disabled:opacity-50">Cancel</button>
          <button type="button" disabled={sending || nothing} title="Ctrl+Enter" onClick={() => void submit()} className="h-7 rounded-md bg-primary px-2.5 font-medium text-primary-foreground disabled:opacity-50">
            {sending ? "Sending…" : "Submit"}
          </button>
        </div>
      </div>
    </div>
  );
}
