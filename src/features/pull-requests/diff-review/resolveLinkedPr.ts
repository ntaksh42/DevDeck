import { searchAll } from "@/lib/azdoCommands";
import { linkedReviewSummary } from "../toReviewSummary";
import type { LinkedDiff } from "./openPrDiffReview";

export async function resolveLinkedPr(target: LinkedDiff) {
  const { organizationId, repositoryId, pullRequestId } = target;
  const { pullRequests } = await searchAll({
    organizationId, query: String(pullRequestId), kind: "linkedPullRequest",
  });
  const pr = pullRequests.find((row) =>
    row.organizationId === organizationId && row.pullRequestId === pullRequestId &&
    (!repositoryId || row.repositoryId.toLowerCase() === repositoryId.toLowerCase())
  );
  if (!pr) throw new Error(`Pull request !${pullRequestId} not found in ${organizationId}.`);
  return linkedReviewSummary(pr);
}
