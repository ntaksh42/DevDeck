import type { QueryClient } from "@tanstack/react-query";
import { getPullRequestReview, searchAll, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { linkedReviewSummary } from "../toReviewSummary";
import type { LinkedDiff } from "./openPrDiffReview";

export async function resolveLinkedPr(target: LinkedDiff, client: QueryClient): Promise<ReviewPullRequestSummary> {
  const { organizationId, repositoryId, pullRequestId } = target;
  if (target.github) {
    // GitHub PR numbers are scoped to owner/repo and its provider has no palette search.
    const [owner, repo] = repositoryId?.split("/") ?? [];
    if (!owner || !repo || !repositoryId) throw new Error("GitHub pull request repository is missing.");
    const locator = { organizationId, projectId: owner, repositoryId, pullRequestId };
    const review = await client.fetchQuery({
      queryKey: ["prReview", organizationId, repositoryId, pullRequestId],
      queryFn: () => getPullRequestReview(locator),
    });
    return {
      ...locator,
      projectName: owner,
      repositoryName: repo,
      title: review.title,
      targetRefName: review.targetRefName,
      createdBy: review.createdBy,
      creationDate: review.creationDate ?? "",
      isDraft: review.isDraft,
      webUrl: `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pull/${pullRequestId}`,
      myVote: 0,
      myVoteLabel: "No Vote",
      myIsRequired: false,
      mergeStatus: null,
      ciStatus: null,
      ciContext: null,
      ciCheckCount: 0,
    };
  }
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
