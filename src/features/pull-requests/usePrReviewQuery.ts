import { useQuery } from "@tanstack/react-query";
import { getPullRequestReview, prLocator, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { whenSettled } from "@/lib/settledFetch";

/**
 * The selected PR's review. Read it in the component that shows it rather than
 * in the grid's owner, which would redraw the list on every load.
 */
export function usePrReviewQuery(pr: ReviewPullRequestSummary | null) {
  return useQuery({
    queryKey: ["prReview", pr?.organizationId, pr?.repositoryId, pr?.pullRequestId],
    queryFn: async (context) => {
      const locator = prLocator(pr as ReviewPullRequestSummary);
      await whenSettled({ list: "pr", id: locator.pullRequestId }, context);
      return getPullRequestReview(locator);
    },
    enabled: !!pr,
    staleTime: 60_000,
  });
}
