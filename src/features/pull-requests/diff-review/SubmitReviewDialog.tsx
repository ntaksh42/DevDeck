import { isImeComposing } from "@/lib/utils";
import { useRef, useState } from "react";
import { commandErrorMessage, prLocator, type ReviewPullRequestSummary, type SubmitPullRequestVoteInput } from "@/lib/azdoCommands";
import { useFocusTrap } from "@/lib/useFocusTrap";
import type { usePrReviewActions } from "../usePrReviewActions";
import { VOTES } from "./PrDiffChrome";
import { PlaceLabel } from "./ReviewSidePanel";
import type { PendingComment } from "./reviewNotes";

const KEEP = "keep";
/** How many of the files not viewed are named. */
const UNVIEWED_NAMES = 3;
/** The same letters as in the pull request grids. */
const VOTE_KEYS: [string, number][] = [["A", 10], ["S", 5], ["W", -5], ["X", -10], ["0", 0]];
const CHOICES = [
  { value: KEEP, key: "", label: "Keep as is" },
  ...VOTE_KEYS.map(([key, vote]) => ({ value: String(vote), key, label: VOTES.find((option) => option.vote === vote)!.label })),
];

function Kbd({ children }: { children: string }) {
  return <kbd aria-hidden="true" className="rounded-sm border border-border bg-muted px-1 font-mono text-2xs font-normal text-foreground">{children}</kbd>;
}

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
  unviewed = [],
  fileCount = 0,
  newPush = null,
  onPosted,
  onRemove,
  onSubmitAndNext,
  onSent,
  onClose,
}: {
  pr: ReviewPullRequestSummary;
  pending: PendingComment[];
  /** The label of the vote already given. */
  currentVote: string;
  actions: ReturnType<typeof usePrReviewActions>;
  nextPr?: ReviewPullRequestSummary | null;
  /** The files not marked Viewed, of the `fileCount` shown. They are only mentioned. */
  unviewed?: string[];
  fileCount?: number;
  /** A push newer than the version read; `files` is 0 when the changed ones are not known. */
  newPush?: { files: number; onShow: () => void } | null;
  onPosted: (note: PendingComment) => void;
  onRemove: (note: PendingComment) => void;
  onSubmitAndNext?: () => void;
  /** Everything was sent; `vote` is null when only comments were, `moveOn` false when the reader chose to stay. */
  onSent?: (vote: number | null, moveOn: boolean) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [vote, setVote] = useState(KEEP);
  const submitting = useRef(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useFocusTrap(dialogRef);
  const canAdvance = Boolean(nextPr && onSubmitAndNext);
  const nothing = pending.length === 0 && vote === KEEP;

  /** Moves the focus along, so that Enter sends instead of pressing the button focused before. */
  function choose(value: string) {
    setVote(value);
    dialogRef.current?.querySelector<HTMLElement>(`[data-vote="${value}"]`)?.focus();
  }

  /** Leaves the focus on another Remove, so that pressing Enter again does not send the review. */
  function remove(note: PendingComment, button: HTMLElement) {
    const row = button.closest("li");
    const near = (row?.nextElementSibling ?? row?.previousElementSibling)?.querySelector("button");
    (near ?? dialogRef.current?.querySelector<HTMLElement>("[role=radio][aria-checked=true]"))?.focus();
    onRemove(note);
  }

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
      onSent?.(vote === KEEP ? null : Number(vote), advance);
      if (advance && canAdvance) onSubmitAndNext?.();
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
          } else if (event.key === "Enter") {
            // A focused button keeps its plain Enter; Shift+Enter sends from anywhere.
            const modified = event.shiftKey || event.ctrlKey || event.metaKey;
            if (!modified && (event.target as HTMLElement).closest("button:not([role=radio])")) return;
            event.preventDefault();
            // An Enter still held down from before must not send.
            if (!event.repeat) void submit(vote, !modified);
          } else if (newPush && event.key.toLowerCase() === "u" && !event.ctrlKey && !event.metaKey && !event.altKey) {
            event.preventDefault();
            if (!sending && !event.repeat) newPush.onShow();
          } else if (!event.ctrlKey && !event.metaKey && !event.altKey) {
            const inVotes = (event.target as HTMLElement).matches("[role=radio],[role=dialog]");
            const step = !inVotes ? 0 : event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
            // Shift turns 0 into another character.
            const letter = event.code === "Digit0" ? "0" : event.key.toUpperCase();
            const picked = step
              ? CHOICES[(CHOICES.findIndex((choice) => choice.value === vote) + step + CHOICES.length) % CHOICES.length]
              : CHOICES.find((choice) => choice.key === letter);
            if (!picked) return;
            event.preventDefault();
            // The S still held down from opening the dialog must not choose a vote.
            if (sending || (event.repeat && !step)) return;
            choose(picked.value);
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
              <button type="button" disabled={sending} onClick={(event) => remove(note, event.currentTarget)} className="shrink-0 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-destructive disabled:opacity-50">
                Remove
              </button>
            </li>
          ))}
        </ul>
        {unviewed.length > 0 ? (
          <p className="border-t border-border px-4 py-2 text-xs text-warning [overflow-wrap:anywhere]" title={unviewed.join("\n")}>
            {unviewed.length} of {fileCount} {fileCount === 1 ? "file is" : "files are"} not viewed:{" "}
            {unviewed.slice(0, UNVIEWED_NAMES).map((path) => path.split("/").pop()).join(", ")}
            {unviewed.length > UNVIEWED_NAMES ? ` and ${unviewed.length - UNVIEWED_NAMES} more` : ""}
          </p>
        ) : null}
        {newPush ? (
          <div role="status" className="flex items-center gap-3 border-t border-warning/30 bg-warning/10 px-4 py-2 text-xs">
            <span className="min-w-0 flex-1">
              <span className="font-semibold text-warning">New changes were pushed.</span>{" "}
              {newPush.files > 0
                ? `${newPush.files} ${newPush.files === 1 ? "file" : "files"} changed since the version you read.`
                : "You read the earlier version."}
            </span>
            <button type="button" disabled={sending} aria-keyshortcuts="U" onClick={newPush.onShow} className="flex h-6 shrink-0 items-center gap-1.5 rounded border border-input bg-field px-2 font-medium hover:bg-accent disabled:opacity-50">
              Show new changes <Kbd>U</Kbd>
            </button>
          </div>
        ) : null}
        {error ? <p role="alert" className="border-t border-border px-4 py-2 text-destructive">{error}</p> : null}
        <div role="radiogroup" aria-label="Vote" className="border-t border-border p-1.5">
          {CHOICES.map((choice) => {
            const checked = choice.value === vote;
            return (
              <button
                key={choice.value}
                type="button"
                role="radio"
                aria-checked={checked}
                aria-keyshortcuts={choice.key || undefined}
                data-vote={choice.value}
                tabIndex={checked ? 0 : -1}
                autoFocus={choice.value === KEEP}
                disabled={sending}
                onClick={() => choose(choice.value)}
                className={`flex h-7 w-full items-center gap-2.5 rounded border px-2.5 text-left outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50 ${checked ? "border-primary bg-primary/10 font-semibold" : "border-transparent hover:bg-accent"}`}
              >
                <span aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 rounded-full ${checked ? "border-4 border-primary" : "border border-input"}`} />
                <span className="w-5 shrink-0 text-center">{choice.key ? <Kbd>{choice.key}</Kbd> : null}</span>
                {choice.label}
                {choice.value === KEEP ? <span className="ml-auto text-xs font-normal text-muted-foreground">Current: {currentVote}</span> : null}
              </button>
            );
          })}
        </div>
        {nextPr ? (
          <p className="truncate border-t border-border px-4 py-2 text-xs text-muted-foreground" title={`Next: !${nextPr.pullRequestId} ${nextPr.title}`}>
            Next: <span className="font-medium text-foreground">!{nextPr.pullRequestId}</span> {nextPr.title}
          </p>
        ) : null}
        <div className="flex items-center gap-2 border-t border-border px-4 py-2.5">
          <button type="button" disabled={sending} aria-keyshortcuts="Escape" onClick={onClose} className="flex h-7 items-center gap-1.5 rounded-md border border-input bg-field px-2.5 hover:bg-accent disabled:opacity-50">
            Cancel <Kbd>Esc</Kbd>
          </button>
          <span className="flex-1" />
          <button type="button" disabled={sending || nothing} aria-keyshortcuts={canAdvance ? "Shift+Enter" : "Enter"} onClick={() => void submit(vote, !canAdvance)} className={`flex h-7 items-center gap-1.5 rounded-md px-2.5 font-medium disabled:opacity-50 ${canAdvance ? "border border-input bg-field hover:bg-accent" : "bg-primary text-primary-foreground"}`}>
            {sending ? "Sending…" : "Submit"} <Kbd>{canAdvance ? "Shift+Enter" : "Enter"}</Kbd>
          </button>
          {canAdvance ? (
            <button type="button" disabled={sending || nothing} aria-keyshortcuts="Enter" onClick={() => void submit(vote, true)} className="flex h-7 items-center gap-1.5 rounded-md bg-primary px-2.5 font-medium text-primary-foreground disabled:opacity-50">
              {sending ? "Sending…" : "Submit & next"} <Kbd>Enter</Kbd>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
