import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { reviewTriageKey } from "./myReviewsHelpers";
import { usePendingCommentCount } from "./diff-review/reviewNotes";

/** Comments added to a review on this computer that were not sent yet. */
export function UnsentCommentsBadge({ pr }: { pr: Pick<ReviewPullRequestSummary, "organizationId" | "repositoryId" | "pullRequestId"> }) {
  const count = usePendingCommentCount(reviewTriageKey(pr as ReviewPullRequestSummary));
  if (count === 0) return null;
  return (
    <span
      className="inline-flex items-center rounded border border-warning/30 bg-warning/10 px-1.5 py-0.5 text-2xs font-medium text-warning"
      title={`${count} ${count === 1 ? "comment" : "comments"} added to your review but not sent. Open the files (V), then Submit review (Alt+S).`}
    >
      {count} unsent
    </span>
  );
}
