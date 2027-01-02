import { useEffect, useMemo, useState } from "react";
import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import {
  commandErrorMessage,
  getPipelineRunProgress,
  listPipelineRuns,
  type PipelineRunProgress,
  type PipelineRunSummary,
} from "@/lib/azdoCommands";
import type { PipelineRunFilters } from "./pipelineBoard";
import type { BoardRowData } from "./PipelineBoardRow";
import { isInProgressStatus, pipelineRunVisual } from "./pipelineStatus";
import {
  latestRunsQuery,
  pipelineSubscriptionHistoryQueryKey,
  subscriptionKey,
  type PipelineSubscription,
} from "./pipelineSubscriptionsStorage";

const ACTIVE_REFRESH_INTERVAL_MS = 15_000;
const IDLE_REFRESH_INTERVAL_MS = 60_000;
/** A pipeline with a live run, whose stage is on its row. */
const RUNNING_REFRESH_INTERVAL_MS = 30_000;
/** Filtered runs nobody is following. */
const FOLDED_FILTER_REFRESH_INTERVAL_MS = 5 * 60_000;

function combineRunQueries(results: UseQueryResult<PipelineRunSummary[]>[]) {
  return results.map(({ data, isFetching, isLoading, isError, error, dataUpdatedAt, refetch }) => ({
    data, isFetching, isLoading, isError, error, dataUpdatedAt, refetch,
  }));
}

const progressData = (results: UseQueryResult<PipelineRunProgress | null>[]) => results.map(({ data }) => data ?? null);

const keyOf = (sub: PipelineSubscription) => subscriptionKey(sub.organizationId, sub.projectId, sub.definitionId);
const historyKey = (sub: PipelineSubscription) =>
  pipelineSubscriptionHistoryQueryKey(sub.organizationId, sub.projectId, sub.definitionId);

/**
 * The board's rows and the queries behind them. A row's state always comes from
 * the pipeline's newest run; the run filters only choose the runs listed under it.
 */
export function usePipelineBoardRows({
  organizationId,
  subs,
  open,
  showAll,
  filters,
}: {
  organizationId: string;
  subs: PipelineSubscription[];
  /** Pipelines listing their newest runs (all but the folded ones). */
  open: (key: string) => boolean;
  /** Open pipelines listing every run. */
  showAll: ReadonlySet<string>;
  filters: PipelineRunFilters;
}) {
  const rawBranch = filters.branch.trim();
  const [debouncedBranch, setDebouncedBranch] = useState(rawBranch);
  useEffect(() => {
    if (rawBranch === "") {
      setDebouncedBranch("");
      return;
    }
    const timer = window.setTimeout(() => setDebouncedBranch(rawBranch), 300);
    return () => window.clearTimeout(timer);
  }, [rawBranch]);
  const branch = debouncedBranch || undefined;
  const result = filters.result || undefined;
  const requestedForMe = filters.requestedForMe;
  const filtering = !!branch || !!result || requestedForMe;

  // Every pipeline polls so its row stays current, at the idle interval or, with
  // a live run, often enough to follow its stage; the fast active interval is
  // reserved for pipelines listing all their runs, so watching many pipelines
  // does not flood the API with short-interval polls.
  const intervalFor = (sub: PipelineSubscription) => (query: { state: { data?: PipelineRunSummary[] } }) =>
    !query.state.data?.some((run) => isInProgressStatus(run.status))
      ? IDLE_REFRESH_INTERVAL_MS
      : showAll.has(keyOf(sub))
        ? ACTIVE_REFRESH_INTERVAL_MS
        : RUNNING_REFRESH_INTERVAL_MS;
  // Filtered runs are a second query per pipeline: rare unless they are being
  // followed (all listed, or one of them live).
  const historyIntervalFor = (sub: PipelineSubscription) => (query: { state: { data?: PipelineRunSummary[] } }) =>
    showAll.has(keyOf(sub)) ||
    (open(keyOf(sub)) && query.state.data?.some((run) => isInProgressStatus(run.status)))
      ? intervalFor(sub)(query)
      : FOLDED_FILTER_REFRESH_INTERVAL_MS;

  const latestQueries = useQueries({
    combine: combineRunQueries,
    queries: subs.map((sub) => ({
      ...latestRunsQuery(sub),
      enabled: !!organizationId,
      refetchInterval: intervalFor(sub),
    })),
  });

  const running = latestQueries.flatMap((query) => {
    const latest = query.data?.[0];
    return latest && isInProgressStatus(latest.status) ? [latest] : [];
  });
  const progress = useQueries({
    combine: progressData,
    queries: running.map((run) => ({
      queryKey: ["pipelineRunProgress", run.organizationId, run.projectId, run.buildId],
      queryFn: () =>
        getPipelineRunProgress({ organizationId: run.organizationId, projectId: run.projectId, buildId: run.buildId }),
      refetchInterval: RUNNING_REFRESH_INTERVAL_MS,
      // The stage is extra: without it the row still says the run is running.
      retry: false,
    })),
  });

  // The runs listed under a pipeline are its own query when they are not the
  // ones that decide its state: filtered, or watched on one branch and asked for
  // every run.
  const historySubs = subs.filter((sub) => filtering || (sub.branch && showAll.has(keyOf(sub))));
  const historyQueries = useQueries({
    combine: combineRunQueries,
    queries: historySubs.map((sub) => ({
      queryKey: filtering
        ? [...historyKey(sub), branch ?? null, result ?? null, requestedForMe]
        : historyKey(sub),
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
      refetchInterval: historyIntervalFor(sub),
    })),
  });

  // Pair each pipeline with its run queries by original index, before any
  // reordering, so the alignment between subs and queries never breaks.
  const rows = useMemo<BoardRowData[]>(
    () =>
      subs.map((sub, index) => {
        const query = latestQueries[index];
        const own = historySubs.indexOf(sub);
        const history = own >= 0 ? historyQueries[own] : query;
        const runs = query?.data ?? [];
        // The runs already on screen stay while a branch's full history loads.
        const standIn = !filtering && own >= 0 && !history.data && !history.isError;
        const latest = runs[0];
        const visual = pipelineRunVisual(latest?.status, latest?.result);
        return {
          sub,
          key: keyOf(sub),
          runs,
          latest,
          visual,
          progress: (latest && progress[running.indexOf(latest)]) ?? null,
          isRunning: latest != null && visual.tone === "active",
          isLoading: !!query?.isLoading,
          isFetching: !!query?.isFetching || !!history?.isFetching,
          errorMessage: query?.isError ? commandErrorMessage(query.error) : null,
          history: {
            runs: standIn ? runs : (history?.data ?? []),
            isFiltered: filtering,
            isLoading: standIn ? !!query?.isLoading : !!history?.isLoading,
            errorMessage: history?.isError ? commandErrorMessage(history.error) : null,
          },
        };
      }),
    // `historySubs` and `running` follow from these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [subs, latestQueries, historyQueries, progress, filtering, showAll],
  );

  const all = [...latestQueries, ...historyQueries];
  return {
    rows,
    lastUpdated: all.reduce((latest, query) => Math.max(latest, query.dataUpdatedAt ?? 0), 0),
    refreshing: all.some((query) => query.isFetching),
    refresh: () => all.forEach((query) => void query.refetch()),
    /** Brings a folded pipeline's matching runs up to date as it opens. */
    refreshHistory: (key: string) => {
      const index = historySubs.findIndex((sub) => keyOf(sub) === key);
      void historyQueries[index]?.refetch();
    },
  };
}
