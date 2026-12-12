import type { GetLinkedPullRequestStatusInput, LinkedPullRequestStatus } from "@/lib/azdoCommands";

const BASE: Omit<LinkedPullRequestStatus, "pullRequestId" | "title"> = {
  status: "active",
  isDraft: false,
  closedDate: null,
  targetBranch: "main",
  approvals: 0,
  reviewerCount: 2,
  approved: false,
  changesRequested: false,
  hasConflicts: false,
  ciStatus: "succeeded",
  openCommentCount: 0,
  myVoteLabel: null,
};

function demoStatuses(): LinkedPullRequestStatus[] {
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  return [
    {
      ...BASE,
      pullRequestId: 101,
      title: "Add rate limiter to API gateway",
      ciStatus: "failed",
      approvals: 1,
      openCommentCount: 3,
      myVoteLabel: "No Vote",
    },
    { ...BASE, pullRequestId: 102, title: "Sign tokens with RS256", approvals: 2, approved: true, myVoteLabel: "Approved" },
    { ...BASE, pullRequestId: 103, title: "Guard the splash screen on Android 14", isDraft: true },
    { ...BASE, pullRequestId: 104, title: "Biometric prompt for payments", approvals: 1 },
    {
      ...BASE,
      pullRequestId: 9001,
      title: "Stop retrying 429 without backoff",
      status: "completed",
      closedDate: daysAgo(2),
      targetBranch: "release/2.4",
      approvals: 2,
      approved: true,
      ciStatus: null,
      openCommentCount: null,
      myVoteLabel: "Approved",
    },
  ];
}

export function demoLinkedPullRequestStatus(
  input?: GetLinkedPullRequestStatusInput,
): LinkedPullRequestStatus | null {
  const status = demoStatuses().find((pr) => pr.pullRequestId === input?.pullRequestId);
  if (!status) return null;
  return input?.includeComments ? status : { ...status, openCommentCount: null };
}
