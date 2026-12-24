import { useQuery } from "@tanstack/react-query";
import { getWorkItemSummaries, type ReviewPullRequestSummary, type WorkItemSummary } from "@/lib/azdoCommands";

/** Type, title and state of the linked work items, read in one request. */
export function useLinkedWorkItemSummaries(pr: ReviewPullRequestSummary, ids: number[]): { byId: Map<number, WorkItemSummary>; loading: boolean } {
  const { data, isLoading } = useQuery({
    queryKey: ["prWorkItemSummaries", pr.organizationId, ids.join(",")],
    queryFn: () => getWorkItemSummaries({ organizationId: pr.organizationId, ids }),
    enabled: ids.length > 0,
    staleTime: 60_000,
    retry: false,
  });
  return { byId: new Map(data?.map((item) => [item.id, item])), loading: isLoading };
}
