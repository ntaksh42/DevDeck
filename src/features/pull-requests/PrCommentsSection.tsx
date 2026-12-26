import type { ReactNode } from "react";
import type { PrReviewer, PrThread } from "@/lib/azdoCommands";
import { StepList } from "@/components/StepList";
import { PrPreviewSection } from "./PrPreviewSection";
import { PrCommentFilter } from "./PrCommentFilter";
import { usePrCommentFilter } from "./usePrCommentFilter";

/** The Comments section of the PR preview, with its filter on the heading row. */
export function PrCommentsSection({
  threads,
  reviewers,
  prKey,
  pinned,
  renderThread,
}: {
  threads: PrThread[];
  reviewers: PrReviewer[];
  prKey: string;
  pinned: ReactNode;
  renderThread: (thread: PrThread) => ReactNode;
}) {
  const state = usePrCommentFilter(threads, reviewers, prKey);
  const count = state.isFiltered ? `${state.visible.length}/${threads.length}` : `${threads.length}`;
  return (
    <PrPreviewSection
      title={`Comments (${count})`}
      className="px-2"
      headerAction={threads.length > 0 ? <PrCommentFilter state={state} /> : null}
      pinned={pinned}
    >
      <div className="flex flex-col gap-2 pb-2">
        {threads.length === 0 ? (
          <p className="text-xs text-muted-foreground">No comments yet.</p>
        ) : state.visible.length === 0 ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            No comments match the filter.
            <button
              type="button"
              onClick={state.clear}
              className="rounded border border-border px-2 py-px text-2xs text-foreground hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-ring"
            >
              Clear filter
            </button>
          </p>
        ) : (
          <StepList items={state.visible} noun="comments" render={renderThread} />
        )}
      </div>
    </PrPreviewSection>
  );
}
