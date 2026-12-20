import type { MyCreatedPullRequestSummary, ReviewPullRequestSummary } from "@/lib/azdoCommands";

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

export function isAuthoredRow(pr: ReviewPullRequestSummary): pr is ReviewPullRequestSummary & MyCreatedPullRequestSummary {
  return "approvals" in pr && "readyToMerge" in pr;
}
