import type { MyCreatedPullRequestSummary, PullRequestSummary, ReviewPullRequestSummary } from "@/lib/azdoCommands";

/** The review panels take the review-inbox shape; an authored PR is always active. */
export function toReviewSummary(pr: MyCreatedPullRequestSummary): ReviewPullRequestSummary {
  return {
    ...pr,
    createdBy: "You",
    status: "active",
    myVote: 0,
    myVoteLabel: "No Vote",
    myIsRequired: false,
    mergeStatus: pr.mergeStatus ?? null,
    ciStatus: pr.ciStatus ?? null,
    ciContext: pr.ciContext ?? null,
    ciCheckCount: pr.ciCheckCount ?? 0,
  };
}

// Adapts a looked-up PR to the shape the diff review takes; it refetches the
// real review (vote/reviewers/threads) by locator, so these are defaults.
export function linkedReviewSummary(pr: PullRequestSummary): ReviewPullRequestSummary {
  return {
    ...pr,
    myVote: 0,
    myVoteLabel: "No Vote",
    myIsRequired: false,
    mergeStatus: null,
    ciStatus: null,
    ciContext: null,
    ciCheckCount: 0,
  };
}

export function isAuthoredRow(pr: ReviewPullRequestSummary): pr is ReviewPullRequestSummary & MyCreatedPullRequestSummary {
  return "approvals" in pr && "readyToMerge" in pr;
}
