import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { commandErrorMessage, searchAll, type SearchAllResult } from "@/lib/azdoCommands";

type ItemKind = "workItems" | "pullRequests";

/**
 * Work items and pull requests for the palette. They are asked for separately:
 * the pull requests of every project take far longer to go through than the
 * one work item query, whose results would otherwise wait for them.
 */
export function usePaletteItemSearch({ organizationId, kind, query, enabled }: {
  organizationId: string | undefined;
  /** Only this kind; both without one. */
  kind: ItemKind | null;
  query: string;
  enabled: boolean;
}): { data: SearchAllResult | undefined; isFetching: boolean; error: string | undefined } {
  // A number can be the ID of either, and the exact match goes first.
  const isId = /^\d+$/.test(query);
  const useKind = (which: ItemKind) =>
    useQuery({
      queryKey: ["searchAll", organizationId, which, query],
      queryFn: () => searchAll({
        organizationId,
        query,
        kind: which,
        // One lookup answers for an ID, so a closed pull request costs nothing extra.
        ...(which === "pullRequests" && isId ? { prStatuses: ["active", "completed", "abandoned"] } : {}),
      }),
      enabled: enabled && (kind === null || kind === which),
      staleTime: 15_000,
      retry: false,
    });
  const workItems = useKind("workItems");
  const pullRequests = useKind("pullRequests");

  const wantsWorkItems = enabled && kind !== "pullRequests";
  const wantsPullRequests = enabled && kind !== "workItems";
  const workItemsPending = wantsWorkItems && workItems.isPending;
  const pullRequestsPending = wantsPullRequests && pullRequests.isPending;
  // Rows never come in above others that are already shown: Enter would run
  // another one than the reader saw. Pull requests are listed below.
  const waiting = workItemsPending || (isId && pullRequestsPending);
  const workItemsData = wantsWorkItems && !waiting ? workItems.data : undefined;
  const pullRequestsData = wantsPullRequests && !waiting ? pullRequests.data : undefined;
  const failures = [
    wantsWorkItems && workItems.isError ? commandErrorMessage(workItems.error) : "",
    wantsPullRequests && pullRequests.isError ? commandErrorMessage(pullRequests.error) : "",
  ].filter(Boolean);
  // Both fail with the same words when the connection itself is the reason.
  const failure = [...new Set(failures)].join("; ");

  const data = useMemo<SearchAllResult | undefined>(() => {
    if (!workItemsData && !pullRequestsData) return undefined;
    const warnings = [workItemsData?.warnings, pullRequestsData?.warnings, failure || undefined].flat();
    return {
      workItems: workItemsData?.workItems ?? [],
      pullRequests: pullRequestsData?.pullRequests ?? [],
      totals: {
        workItems: workItemsData?.totals.workItems ?? 0,
        pullRequests: pullRequestsData?.totals.pullRequests ?? 0,
      },
      warnings: [...new Set(warnings.filter((warning) => warning !== undefined))],
    };
  }, [workItemsData, pullRequestsData, failure]);

  return {
    data,
    isFetching: workItems.isFetching || pullRequests.isFetching,
    error: failure && !data && !workItemsPending && !pullRequestsPending ? failure : undefined,
  };
}
