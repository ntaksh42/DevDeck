import { isImeComposing } from "@/lib/utils";
import { useRef, useState } from "react";
import { commandErrorMessage, prLocator, type ReviewPullRequestSummary, type SubmitPullRequestVoteInput } from "@/lib/azdoCommands";
import { useFocusTrap } from "@/lib/useFocusTrap";
import type { usePrReviewActions } from "../usePrReviewActions";
import { VOTES } from "./PrDiffChrome";
import { PlaceLabel } from "./ReviewSidePanel";
import type { PendingComment } from "./reviewNotes";

const KEEP = "keep";
/** The same letters as in the pull request grids. */
const VOTE_KEYS: Record<string, number> = { a: 10, s: 5, w: -5, x: -10, "0": 0 };
const keyOfVote = (vote: number) => Object.keys(VOTE_KEYS).find((key) => VOTE_KEYS[key] === vote)?.toUpperCase();

/**
 * Sends the pending comments one by one, then the vote. Each comment leaves
 * the list once it is posted, so after a failure only the rest is sent again.
 */
export function SubmitReviewDialog({
  pr,
  pending,
  currentVote,
  actions,
  nextPr,
  onPosted,
  onRemove,
  onSubmitAndNext,
  onClose,
}: {
  pr: ReviewPullRequestSummary;
  pending: PendingComment[];
  /** The label of the vote already given. */
  currentVote: string;
  actions: ReturnType<typeof usePrReviewActions>;
  nextPr?: ReviewPullRequestSummary | null;
  onPosted: (note: PendingComment) => void;
  onRemove: (note: PendingComment) => void;
  onSubmitAndNext?: () => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [vote, setVote] = useState(KEEP);
  const submitting = useRef(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useFocusTrap(dialogRef);
  const nothing = pending.length === 0 && vote === KEEP;

  async function submit(vote: string, advance = false) {
    if (submitting.current || (pending.length === 0 && vote === KEEP)) return;
    submitting.current = true;
    // The focused control is about to be disabled; the keys have to keep reaching the dialog.
    dialogRef.current?.focus();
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
      if (advance && onSubmitAndNext) onSubmitAndNext();
      else onClose();
    } catch (failure) {
      const detail = posted < pending.length
        ? "The comments listed above were not sent."
        : posted > 0 ? "The comments were sent, the vote was not." : "The vote was not sent.";
      setError(`${commandErrorMessage(failure)} ${detail}`);
      submitting.current = false;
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
        tabIndex={-1}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (isImeComposing(event)) return;
          if (event.key === "Escape" && !sending) {
            event.preventDefault();
            onClose();
          } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            void submit(vote);
          } else if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
            const picked = VOTE_KEYS[event.key.toLowerCase()];
            if (picked === undefined) return;
            // Also keeps the letter from the select, which would jump to an option.
            event.preventDefault();
            // A key still held down from opening the dialog must not vote.
            if (event.repeat || sending) return;
            setVote(String(picked));
            void submit(String(picked));
          }
        }}
        className="flex max-h-[70vh] w-[min(36rem,90vw)] flex-col rounded-lg border border-border bg-card text-sm shadow-lg outline-none"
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
              <button type="button" disabled={sending} onClick={() => { onRemove(note); dialogRef.current?.focus(); }} className="shrink-0 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-destructive disabled:opacity-50">
                Remove
              </button>
            </li>
          ))}
        </ul>
        {error ? <p role="alert" className="border-t border-border px-4 py-2 text-destructive">{error}</p> : null}
        {nextPr ? (
          <p className="truncate border-t border-border px-4 pt-2 text-xs text-muted-foreground" title={`Next: !${nextPr.pullRequestId} ${nextPr.title}`}>
            Next: <span className="font-medium text-foreground">!{nextPr.pullRequestId}</span> {nextPr.title}
          </p>
        ) : null}
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-4 pt-2.5 text-xs text-muted-foreground">
          <span>{pending.length > 0 ? "Vote and send all now:" : "Vote now:"}</span>
          {VOTES.map((option) => (
            <span key={option.vote} className="whitespace-nowrap">
              <kbd className="rounded-sm border border-border bg-muted px-1 font-mono text-2xs text-foreground">{keyOfVote(option.vote)}</kbd> {option.label}
            </span>
          ))}
        </p>
        <div className="flex items-center gap-2 px-4 py-2.5">
          <label className="flex items-center gap-1.5">
            Vote
            <select autoFocus value={vote} disabled={sending} onChange={(event) => setVote(event.target.value)} className="h-7 rounded-md border border-input bg-field px-1.5">
              <option value={KEEP}>Keep as is ({currentVote})</option>
              {VOTES.map((option) => <option key={option.vote} value={option.vote}>{option.label}</option>)}
            </select>
          </label>
          <span className="flex-1" />
          <button type="button" disabled={sending} onClick={onClose} className="h-7 rounded-md border border-input bg-field px-2.5 hover:bg-accent disabled:opacity-50">Cancel</button>
          <button type="button" disabled={sending || nothing} title="Ctrl+Enter" onClick={() => void submit(vote)} className={`h-7 rounded-md px-2.5 font-medium disabled:opacity-50 ${nextPr && onSubmitAndNext ? "border border-input bg-field hover:bg-accent" : "bg-primary text-primary-foreground"}`}>
            {sending ? "Sending…" : "Submit"}
          </button>
          {nextPr && onSubmitAndNext ? (
            <button type="button" disabled={sending || nothing} onClick={() => void submit(vote, true)} className="h-7 rounded-md bg-primary px-2.5 font-medium text-primary-foreground disabled:opacity-50">
              {sending ? "Sending…" : "Submit & next"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
