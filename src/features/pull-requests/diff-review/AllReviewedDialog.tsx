import { useEffect, useRef } from "react";
import { CheckCircle2 } from "lucide-react";
import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { useFocusTrap } from "@/lib/useFocusTrap";
import { reviewTriageKey } from "../myReviewsHelpers";
import { pendingCommentCount } from "./reviewNotes";

/** Shown once the last pull request of the list has a vote. */
export function AllReviewedDialog({ queue, onBack, onStay }: { queue: ReviewPullRequestSummary[]; onBack: () => void; onStay: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  useFocusTrap(dialogRef);
  useEffect(() => {
    // Submit review gives the focus back to the files as it closes; this comes after it.
    const timer = window.setTimeout(() => backRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, []);
  const waiting = queue.filter((pr) => pr.myVote === -5).length;
  const unsent = queue.filter((pr) => pendingCommentCount(reviewTriageKey(pr)) > 0).length;
  const facts = [
    `${queue.length} voted`,
    waiting ? `${waiting} waiting for author` : "",
    unsent ? `${unsent} with unsent comments` : "",
  ].filter(Boolean);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 pt-[20vh]">
      <div
        ref={dialogRef} role="dialog" aria-modal="true" aria-label="All reviewed" tabIndex={-1}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") { event.preventDefault(); onStay(); }
          // The Enter that sent the review can still be down.
          else if (event.key === "Enter" && event.repeat) event.preventDefault();
        }}
        className="w-[min(26rem,90vw)] rounded-lg border border-border bg-card p-5 text-center text-sm shadow-lg outline-none"
      >
        <CheckCircle2 className="mx-auto h-7 w-7 text-success" aria-hidden="true" />
        <h2 className="mt-2 text-base font-semibold">All reviewed</h2>
        <p className="mt-1 text-muted-foreground">No pull request in the list is left without your vote.</p>
        <p className="mt-1 text-muted-foreground">{facts.join(" · ")}</p>
        <div className="mt-4 flex justify-center gap-2">
          <button ref={backRef} type="button" onClick={onBack} className="h-7 rounded-md bg-primary px-3 font-medium text-primary-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Back to list</button>
          <button type="button" onClick={onStay} aria-keyshortcuts="Escape" title="Stay here (Esc)" className="h-7 rounded-md border border-input bg-field px-3 hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">Stay here</button>
        </div>
      </div>
    </div>
  );
}
