import { z } from "zod";
import { invokeCommand } from "./runtime";

export const pullRequestSummarySchema = z.object({
  organizationId: z.string(),
  projectId: z.string(),
  projectName: z.string(),
  repositoryId: z.string(),
  repositoryName: z.string(),
  pullRequestId: z.number(),
  title: z.string(),
  status: z.string(),
  createdBy: z.string().nullable(),
  creationDate: z.string(),
  closedDate: z.string().nullable(),
  sourceRefName: z.string(),
  targetRefName: z.string(),
  webUrl: z.string().nullable(),
  isDraft: z.boolean(),
});

export const pullRequestSummariesSchema = z.array(pullRequestSummarySchema);

export type PullRequestSummary = z.infer<typeof pullRequestSummarySchema>;

export const reviewPullRequestSummarySchema = z.object({
  organizationId: z.string(),
  projectId: z.string(),
  projectName: z.string(),
  repositoryId: z.string(),
  repositoryName: z.string(),
  pullRequestId: z.number(),
  title: z.string(),
  createdBy: z.string().nullable(),
  creationDate: z.string(),
  targetRefName: z.string(),
  webUrl: z.string().nullable(),
  myVote: z.number(),
  myVoteLabel: z.string(),
  myIsRequired: z.boolean(),
  isDraft: z.boolean(),
  // Only populated for PRs looked up by number (which can be non-active)
  //; My Reviews only ever returns active PRs. Lets the review panel
  // tell an abandoned PR apart from an active one (e.g. to offer Reactivate
  // instead of Abandon).
  status: z.string().optional(),
  mergeStatus: z.string().nullable().default(null),
  // Aggregate CI verdict: "succeeded" | "failed" | "in_progress" | "none".
  // null means CI was never fetched for this PR (treated as unknown/none).
  ciStatus: z.string().nullable().default(null),
  ciContext: z.string().nullable().default(null),
  ciCheckCount: z.number().default(0),
  // Tip of the source branch; null when the sync has not seen it.
  sourceCommitId: z.string().nullable().optional(),
});

export const reviewPullRequestSummariesSchema = z.array(reviewPullRequestSummarySchema);

export const myCreatedPullRequestSummarySchema = z.object({
  organizationId: z.string(),
  projectId: z.string(),
  projectName: z.string(),
  repositoryId: z.string(),
  repositoryName: z.string(),
  pullRequestId: z.number(),
  title: z.string(),
  creationDate: z.string(),
  sourceRefName: z.string(),
  targetRefName: z.string(),
  webUrl: z.string().nullable(),
  isDraft: z.boolean(),
  // How many reviewers approved (vote === 10) out of the total assigned.
  approvals: z.number(),
  reviewerCount: z.number(),
  readyToMerge: z.boolean().default(false),
  mergeStatus: z.string().nullable().optional(),
  ciStatus: z.string().nullable().optional(),
  ciContext: z.string().nullable().optional(),
  ciCheckCount: z.number().optional(),
});

export const myCreatedPullRequestSummariesSchema = z.array(myCreatedPullRequestSummarySchema);

const myCreatedPullRequestsResultSchema = z.object({
  pullRequests: myCreatedPullRequestSummariesSchema,
  warnings: z.array(z.string()),
});

export type MyCreatedPullRequestsResult = z.infer<typeof myCreatedPullRequestsResultSchema>;

export type MyCreatedPullRequestSummary = z.infer<typeof myCreatedPullRequestSummarySchema>;

export type ReviewPullRequestSummary = z.infer<typeof reviewPullRequestSummarySchema>;

export type ListMyReviewPullRequestsInput = {
  organizationId?: string;
};

export type ListMyCreatedPullRequestsInput = {
  organizationId?: string;
};

export async function listMyReviewPullRequests(
  input: ListMyReviewPullRequestsInput,
): Promise<ReviewPullRequestSummary[]> {
  const result = await invokeCommand("list_my_review_pull_requests", { input });
  return reviewPullRequestSummariesSchema.parse(result);
}

export async function listMyCreatedPullRequests(
  input: ListMyCreatedPullRequestsInput,
): Promise<MyCreatedPullRequestsResult> {
  const result = await invokeCommand("list_my_created_pull_requests", { input });
  return myCreatedPullRequestsResultSchema.parse(result);
}
