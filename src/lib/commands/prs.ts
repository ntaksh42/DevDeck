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

const pullRequestSearchResultSchema = z.object({
  pullRequests: pullRequestSummariesSchema,
  total: z.number(),
  truncated: z.boolean(),
  warnings: z.array(z.string()),
  searchId: z.string().optional(),
  continuationToken: z.string().nullable().optional(),
  scannedCount: z.number().optional(),
  searchComplete: z.boolean().optional(),
  hasMore: z.boolean().optional(),
  failedScopes: z.array(z.string()).optional(),
});

export type PullRequestSummary = z.infer<typeof pullRequestSummarySchema>;
export type PullRequestSearchResult = z.infer<typeof pullRequestSearchResultSchema>;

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
  // Only populated for PRs sourced from PR Search (which can query non-active
  // statuses); My Reviews only ever returns active PRs. Lets the review panel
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

export type SearchPullRequestsInput = {
  organizationId?: string;
  query?: string;
  /** Statuses to include. Empty/omitted defaults to active only. */
  statuses?: ("active" | "completed" | "abandoned")[];
  /** Projects to include. Empty/omitted means all projects. */
  projectIds?: string[];
  /** Repositories to include. Empty/omitted means all repositories. */
  repositoryIds?: string[];
  /** Target branches to include, e.g. ["main", "release"]. */
  targetBranches?: string[];
  /** Inclusive date window as "YYYY-MM-DD" (days on the user's calendar). */
  fromDate?: string;
  toDate?: string;
  /** Minutes local time is ahead of UTC, so the window covers local days. */
  utcOffsetMinutes?: number;
  /** Which date the window applies to. Defaults to "created". */
  dateBasis?: "created" | "closed";
  excludeDrafts?: boolean;
  /** Result ordering. Defaults to "created". */
  sortBy?: "created" | "closed" | "title";
  /** Opt into bounded live exploration rather than the legacy cached lookup. */
  progressive?: boolean;
  searchId?: string;
  continuationToken?: string;
  retryFailed?: boolean;
  /** Identity IDs; `me` resolves to the current connection's signed-in user. */
  authorId?: string;
  reviewerId?: string;
  excludeWords?: string;
};

export type ListMyReviewPullRequestsInput = {
  organizationId?: string;
};

export type ListMyCreatedPullRequestsInput = {
  organizationId?: string;
};

export async function searchPullRequests(
  input: SearchPullRequestsInput,
): Promise<PullRequestSearchResult> {
  const result = await invokeCommand("search_pull_requests", { input });
  return pullRequestSearchResultSchema.parse(result);
}

export async function stopPullRequestSearch(input: {
  organizationId?: string;
  searchId: string;
}): Promise<void> {
  await invokeCommand("stop_pull_request_search", { input });
}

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
