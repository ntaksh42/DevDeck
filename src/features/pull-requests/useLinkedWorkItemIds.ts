import { useMemo } from "react";
import { useQuery, type QueryFunctionContext } from "@tanstack/react-query";
import {
  commandErrorMessage,
  listPullRequestCommits,
  listPullRequestWorkItems,
  prLocator,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { extractWorkItemMentions } from "@/lib/crossLinks";
import { whenSettled } from "@/lib/settledFetch";
import { usePrReviewQuery } from "./usePrReviewQuery";

/** Work items linked to the PR: Azure DevOps links plus `AB#NNN` mentions. */
export function useLinkedWorkItemIds(pr: ReviewPullRequestSummary): {
  ids: number[];
  loading: boolean;
  /** Also false only once the `AB#` mention sources have answered. */
  settled: boolean;
  error: string | null;
} {
  const fetchSettled = <T,>(fetch: (locator: ReturnType<typeof prLocator>) => Promise<T>) =>
    async (context: QueryFunctionContext) => {
      await whenSettled({ list: "pr", id: pr.pullRequestId }, context);
      return fetch(prLocator(pr));
    };
  const linksQuery = useQuery({
    queryKey: ["prWorkItems", pr.organizationId, pr.repositoryId, pr.pullRequestId],
    queryFn: fetchSettled(listPullRequestWorkItems),
    staleTime: 60_000,
  });
  // Same keys as the Conversation tab, so these are cache hits once it loaded;
  // they only add AB# mentions the API link list does not carry.
  const reviewQuery = usePrReviewQuery(pr);
  const commitsQuery = useQuery({
    queryKey: ["prCommits", pr.organizationId, pr.repositoryId, pr.pullRequestId],
    queryFn: fetchSettled(listPullRequestCommits),
    staleTime: 60_000,
  });
  const ids = useMemo(() => {
    const merged = new Set<number>(linksQuery.data ?? []);
    for (const id of extractWorkItemMentions([
      reviewQuery.data?.description,
      ...(commitsQuery.data?.map((commit) => commit.comment) ?? []),
    ])) {
      merged.add(id);
    }
    return [...merged].sort((a, b) => a - b);
  }, [linksQuery.data, reviewQuery.data, commitsQuery.data]);
  return {
    ids,
    loading: linksQuery.isPending,
    settled: !linksQuery.isPending && !reviewQuery.isPending && !commitsQuery.isPending,
    error: linksQuery.isError && ids.length === 0 ? commandErrorMessage(linksQuery.error) : null,
  };
}
