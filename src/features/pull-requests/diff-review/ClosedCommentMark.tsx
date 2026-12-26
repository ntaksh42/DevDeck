import { MessageSquare } from "lucide-react";
import type { DiffSide } from "./threadPlacement";
import type { ClosedComments } from "./useFileThreads";

/**
 * Stands at the end of a line for the closed threads the filter hides there. CSS draws the count, as in
 * LineEndMarks. Not a Tab stop: Enter on the cursor line does the same.
 */
export function ClosedCommentMark({ closed, index, half }: {
  closed: ClosedComments | undefined;
  index: number;
  /** An unchanged line shows on both halves of the split view: only the thread's own is marked. */
  half: DiffSide | null;
}) {
  const mark = closed?.byLine.get(index);
  if (!closed || !mark || (half && half !== mark.side)) return null;
  const { count, open } = mark;
  const label = `${open ? "Hide" : "Show"} ${count} closed ${count === 1 ? "comment" : "comments"}`;
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      aria-expanded={open}
      title={`${label} (Enter)`}
      className="ml-2 inline-flex select-none items-center gap-0.5 rounded border border-border bg-muted px-1 align-middle font-sans text-2xs text-muted-foreground hover:bg-accent hover:text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
      onMouseDown={(event) => event.stopPropagation()}
      onClick={() => closed.toggle(index)}
    >
      <MessageSquare className="h-3 w-3" aria-hidden="true" />
      <span data-count={count} className="before:content-[attr(data-count)]" />
    </button>
  );
}
