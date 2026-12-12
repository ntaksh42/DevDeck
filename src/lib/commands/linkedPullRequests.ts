import { z } from "zod";
import { invokeCommand } from "./runtime";

const linkedPullRequestStatusSchema = z.object({
  pullRequestId: z.number(),
  title: z.string(),
  /** "active" | "completed" | "abandoned" */
  status: z.string(),
  isDraft: z.boolean(),
  closedDate: z.string().nullable(),
  targetBranch: z.string(),
  approvals: z.number(),
  reviewerCount: z.number(),
  approved: z.boolean(),
  changesRequested: z.boolean(),
  hasConflicts: z.boolean(),
  /** "succeeded" | "failed" | "in_progress" | "none"; null when unknown. */
  ciStatus: z.string().nullable(),
  openCommentCount: z.number().nullable(),
  /** Null when the signed-in user is not a reviewer. */
  myVoteLabel: z.string().nullable(),
});

export type LinkedPullRequestStatus = z.infer<typeof linkedPullRequestStatusSchema>;

export type GetLinkedPullRequestStatusInput = {
  organizationId?: string;
  pullRequestId: number;
  /** Also count unresolved comments (one more request). */
  includeComments?: boolean;
};

/** Null when the pull request was deleted or is not visible to the user. */
export async function getLinkedPullRequestStatus(
  input: GetLinkedPullRequestStatusInput,
): Promise<LinkedPullRequestStatus | null> {
  const result = await invokeCommand("get_linked_pull_request_status", { input });
  return linkedPullRequestStatusSchema.nullable().parse(result);
}
