import { useQuery } from "@tanstack/react-query";
import { getPullRequestReview, prLocator, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { useSettled } from "@/lib/useSettled";
import { reviewTriageKey } from "./myReviewsHelpers";

/**
 * False while the selection runs over rows (a held arrow key). Every PR passed
 * would otherwise cost about six requests nobody reads the answer to.
 */
export function usePrSettled(pr: ReviewPullRequestSummary | null): boolean {
  return useSettled(pr ? reviewTriageKey(pr) : null);
}

/**
 * The selected PR's review. Read it in the component that shows it rather than
 * in the grid's owner, which would redraw the list on every load.
 */
export function usePrReviewQuery(pr: ReviewPullRequestSummary | null) {
  const settled = usePrSettled(pr);
  return useQuery({
    queryKey: ["prReview", pr?.organizationId, pr?.repositoryId, pr?.pullRequestId],
    queryFn: () => getPullRequestReview(prLocator(pr as ReviewPullRequestSummary)),
    enabled: !!pr && settled,
    staleTime: 60_000,
  });
}
