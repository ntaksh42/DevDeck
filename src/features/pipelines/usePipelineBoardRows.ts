import { useMemo } from "react";
import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import { commandErrorMessage, listPipelineRuns, type PipelineRunSummary } from "@/lib/azdoCommands";
import type { PipelineRunFilters } from "./pipelineBoard";
import type { BoardRowData } from "./PipelineBoardRow";
import { isInProgressStatus, pipelineRunVisual } from "./pipelineStatus";
import {
  pipelineSubscriptionHistoryQueryKey,
  subscriptionKey,
  type PipelineSubscription,
} from "./pipelineSubscriptionsStorage";

const ACTIVE_REFRESH_INTERVAL_MS = 15_000;
const IDLE_REFRESH_INTERVAL_MS = 60_000;
/** A folded pipeline only shows how many runs match the filter. */
const FOLDED_FILTER_REFRESH_INTERVAL_MS = 5 * 60_000;

function combineRunQueries(results: UseQueryResult<PipelineRunSummary[]>[]) {
  return results.map(({ data, isFetching, isLoading, isError, error, dataUpdatedAt, refetch }) => ({
    data, isFetching, isLoading, isError, error, dataUpdatedAt, refetch,
  }));
}

const keyOf = (sub: PipelineSubscription) => subscriptionKey(sub.organizationId, sub.projectId, sub.definitionId);

/**
 * The board's rows and the queries behind them. A row's state always comes from
 * the pipeline's newest run; the run filters only choose the runs listed under it.
 */
export function usePipelineBoardRows({
  organizationId,
  subs,
  temp,
  expanded,
  filters,
}: {
  organizationId: string;
  subs: PipelineSubscription[];
  temp: PipelineSubscription | null;
  expanded: ReadonlySet<string>;
  filters: PipelineRunFilters;
}) {
  const branch = filters.branch.trim() || undefined;
  const result = filters.result || undefined;
  const requestedForMe = filters.requestedForMe;
  const filtering = !!branch || !!result || requestedForMe;

  // Collapsed pipelines keep polling so the header badge stays current, but only
  // at the idle interval; the fast active interval is reserved for expanded
  // (visible) pipelines with a live run, so watching many pipelines does not
  // flood the API with short-interval polls.
  const openInterval = (query: { state: { data?: PipelineRunSummary[] } }) =>
    query.state.data?.some((run) => isInProgressStatus(run.status))
      ? ACTIVE_REFRESH_INTERVAL_MS
      : IDLE_REFRESH_INTERVAL_MS;

  const latestQueries = useQueries({
    combine: combineRunQueries,
    queries: subs.map((sub) => ({
      queryKey: pipelineSubscriptionHistoryQueryKey(organizationId, sub.projectId, sub.definitionId),
      queryFn: () =>
        listPipelineRuns({ organizationId, projectId: sub.projectId, definitionId: sub.definitionId }),
      enabled: !!organizationId,
      refetchInterval: expanded.has(keyOf(sub)) ? openInterval : IDLE_REFRESH_INTERVAL_MS,
    })),
  });

  const filteredQueries = useQueries({
    combine: combineRunQueries,
    queries: (filtering ? subs : []).map((sub) => ({
      queryKey: [
        ...pipelineSubscriptionHistoryQueryKey(organizationId, sub.projectId, sub.definitionId),
        branch ?? null,
        result ?? null,
        requestedForMe,
      ],
      queryFn: () =>
        listPipelineRuns({
          organizationId,
          projectId: sub.projectId,
          definitionId: sub.definitionId,
          branch,
          result,
          requestedForMe: requestedForMe || undefined,
        }),
      enabled: !!organizationId,
      refetchInterval: expanded.has(keyOf(sub)) ? openInterval : FOLDED_FILTER_REFRESH_INTERVAL_MS,
    })),
  });

  // Pair each pipeline with its run queries by original index, before any
  // reordering, so the alignment between subs and queries never breaks.
  const rows = useMemo<BoardRowData[]>(
    () =>
      subs.map((sub, index) => {
        const query = latestQueries[index];
        const history = filtering ? filteredQueries[index] : query;
        const runs = query?.data ?? [];
        const latest = runs[0];
        const visual = pipelineRunVisual(latest?.status, latest?.result);
        return {
          sub,
          key: keyOf(sub),
          isTemp: sub === temp,
          runs,
          latest,
          visual,
          isRunning: latest != null && visual.tone === "active",
          isFetching: !!query?.isFetching || !!history?.isFetching,
          errorMessage: query?.isError ? commandErrorMessage(query.error) : null,
          history: {
            runs: history?.data ?? [],
            isFiltered: filtering,
            isLoading: !!history?.isLoading,
            errorMessage: history?.isError ? commandErrorMessage(history.error) : null,
          },
        };
      }),
    [subs, latestQueries, filteredQueries, filtering, temp],
  );

  const all = [...latestQueries, ...filteredQueries];
  return {
    rows,
    lastUpdated: all.reduce((latest, query) => Math.max(latest, query.dataUpdatedAt ?? 0), 0),
    refreshing: all.some((query) => query.isFetching),
    refresh: () => all.forEach((query) => void query.refetch()),
    /** Brings a folded pipeline's matching runs up to date as it opens. */
    refreshHistory: (key: string) => {
      const index = subs.findIndex((sub) => keyOf(sub) === key);
      void filteredQueries[index]?.refetch();
    },
  };
}
