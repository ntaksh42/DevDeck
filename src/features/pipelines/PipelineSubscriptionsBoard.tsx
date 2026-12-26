import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePublishAgentSubject } from "@/components/agent/agentSubject";
import { commandErrorMessage, listPipelineRuns, type PipelineRunSummary } from "@/lib/azdoCommands";
import {
  type BoardSort,
  type BoardStatusFilter,
  filterBoardRows,
  isFailedRow,
  isRunningRow,
  loadBoardSort,
  NO_RUN_FILTERS,
  type PipelineRunFilters,
  saveBoardSort,
  sortBoardRows,
} from "./pipelineBoard";
import { pipelineRunSubject } from "./pipelineAgent";
import { findBoardHeader } from "./pipelineBoard";
import { PipelineBoardStatus, PipelineBoardToolbar } from "./PipelineBoardChrome";
import { type BoardRowData, PipelineBoardRow } from "./PipelineBoardRow";
import type { RunSelection } from "./PipelineRunsGrid";
import { isInProgressStatus, pipelineRunVisual } from "./pipelineStatus";
import {
  pipelineSubscriptionHistoryQueryKey,
  subscriptionKey,
  type PipelineSubscription,
} from "./pipelineSubscriptionsStorage";
import { useElementWidth } from "@/lib/useElementWidth";
import { usePipelineManualOrder } from "./usePipelineManualOrder";

const ACTIVE_REFRESH_INTERVAL_MS = 15_000;
const IDLE_REFRESH_INTERVAL_MS = 60_000;
// Panel widths at which the optional history cells / extra run columns fit.
const SPARK_MIN_WIDTH = 560;
const WIDE_COLUMNS_MIN_WIDTH = 900;

/** The pipeline the view's actions (Queue run, Watch, Definition, preview) apply to. */
export type BoardTarget = {
  sub: PipelineSubscription;
  isTemp: boolean;
  latest: PipelineRunSummary | undefined;
};

function combineRunQueries(results: UseQueryResult<PipelineRunSummary[]>[]) {
  return results.map(({ data, isFetching, isLoading, isError, error, dataUpdatedAt, refetch }) => ({
    data, isFetching, isLoading, isError, error, dataUpdatedAt, refetch,
  }));
}

export function PipelineSubscriptionsBoard({
  organizationId,
  subscriptions,
  tempSubscription = null,
  focusRequest = null,
  shownKey = null,
  selectedBuildId,
  filters = NO_RUN_FILTERS,
  approvalCount = 0,
  approvalsOpen = false,
  emptyContent,
  onSelectRun,
  onTargetChange,
  onFocusPipeline,
  onRemove,
  onQueue,
  onToggleWatch,
  onShowDefinition,
  onToggleApprovals,
  toolbarSlot,
  holdTarget = false,
}: {
  organizationId: string;
  subscriptions: PipelineSubscription[];
  /** A picked but unwatched pipeline, shown first as a dashed row. */
  tempSubscription?: PipelineSubscription | null;
  /** Moves focus to this row's header; a new nonce repeats the request. */
  focusRequest?: { key: string; nonce: number } | null;
  /** The pipeline of the run in the preview: the target until a row has had focus. */
  shownKey?: string | null;
  selectedBuildId: number | null;
  filters?: PipelineRunFilters;
  approvalCount?: number;
  approvalsOpen?: boolean;
  /** Shown instead of the default hint when nothing is watched. */
  emptyContent?: ReactNode;
  onSelectRun: (selection: RunSelection) => void;
  /** Reports the focused pipeline (before any focus: a running one, else the first) and its latest run. */
  onTargetChange?: (target: BoardTarget | null) => void;
  /** A pipeline header received focus: the preview goes back to following it. */
  onFocusPipeline?: () => void;
  /** Delete on a row: unwatch it, or dismiss the temporary row. */
  onRemove: (sub: PipelineSubscription, isTemp: boolean) => void;
  onQueue?: () => void;
  onToggleWatch?: () => void;
  onShowDefinition?: () => void;
  onToggleApprovals?: () => void;
  /** Dock tab-band element that receives the Sort select and refresh button. */
  toolbarSlot?: HTMLElement | null;
  /** A form is open for the target: polls and filters must not move it to another pipeline. */
  holdTarget?: boolean;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<BoardStatusFilter>(null);
  const [sort, setSort] = useState<BoardSort>(() => loadBoardSort());
  const [rootEl, setRootEl] = useState<HTMLElement | null>(null);
  const width = useElementWidth(rootEl);
  // Width 0 means "not measured yet" (first paint, no layout engine): show the
  // history cells but keep the compact columns.
  const showSpark = width === 0 || width >= SPARK_MIN_WIDTH;
  const wideColumns = width >= WIDE_COLUMNS_MIN_WIDTH;

  const branchCriterion = filters.branch.trim() || undefined;
  const resultCriterion = filters.result || undefined;
  const requestedForMe = filters.requestedForMe;

  const orgSubscriptions = useMemo(
    () => subscriptions.filter((sub) => sub.organizationId === organizationId),
    [subscriptions, organizationId],
  );
  const tempKey = tempSubscription
    ? subscriptionKey(tempSubscription.organizationId, tempSubscription.projectId, tempSubscription.definitionId)
    : null;
  const tempIsWatched = tempKey != null && orgSubscriptions.some(
    (sub) => subscriptionKey(sub.organizationId, sub.projectId, sub.definitionId) === tempKey,
  );
  const temp = tempSubscription && tempSubscription.organizationId === organizationId && !tempIsWatched
    ? tempSubscription
    : null;
  const querySubs = useMemo(() => (temp ? [temp, ...orgSubscriptions] : orgSubscriptions), [temp, orgSubscriptions]);

  // Drop expand state for subscriptions that no longer exist, so re-watching a
  // previously expanded pipeline starts collapsed.
  useEffect(() => {
    const liveKeys = new Set(querySubs.map((sub) => subscriptionKey(sub.organizationId, sub.projectId, sub.definitionId)));
    setExpanded((prev) => {
      const next = new Set([...prev].filter((key) => liveKeys.has(key)));
      return next.size === prev.size ? prev : next;
    });
  }, [querySubs]);

  // One runs query per pipeline. Collapsed pipelines keep polling so the
  // header badge stays current, but only at the idle interval; the fast active
  // interval is reserved for expanded (visible) pipelines with a live run, so
  // watching many pipelines does not flood the API with short-interval polls.
  const queries = useQueries({
    combine: combineRunQueries,
    queries: querySubs.map((sub) => {
      const key = subscriptionKey(sub.organizationId, sub.projectId, sub.definitionId);
      const isOpen = expanded.has(key);
      const baseKey = pipelineSubscriptionHistoryQueryKey(organizationId, sub.projectId, sub.definitionId);
      return {
        queryKey:
          branchCriterion || resultCriterion || requestedForMe
            ? [...baseKey, branchCriterion ?? null, resultCriterion ?? null, requestedForMe]
            : baseKey,
        queryFn: () =>
          listPipelineRuns({
            organizationId,
            projectId: sub.projectId,
            definitionId: sub.definitionId,
            branch: branchCriterion,
            result: resultCriterion,
            requestedForMe: requestedForMe || undefined,
          }),
        enabled: !!organizationId,
        refetchInterval: (query: { state: { data?: PipelineRunSummary[] } }) => {
          if (!isOpen) return IDLE_REFRESH_INTERVAL_MS;
          const data = query.state.data;
          return data?.some((run) => isInProgressStatus(run.status))
            ? ACTIVE_REFRESH_INTERVAL_MS
            : IDLE_REFRESH_INTERVAL_MS;
        },
      };
    }),
  });

  // Pair each pipeline with its run query by original index, before any
  // reordering, so the alignment between querySubs and queries never breaks.
  const allRowsWithTemp = useMemo<BoardRowData[]>(
    () =>
      querySubs.map((sub, index) => {
        const key = subscriptionKey(sub.organizationId, sub.projectId, sub.definitionId);
        const query = queries[index];
        const runs = query?.data ?? [];
        const latest = runs[0];
        const visual = pipelineRunVisual(latest?.status, latest?.result);
        return {
          sub,
          key,
          isTemp: sub === temp,
          runs,
          latest,
          visual,
          isRunning: latest != null && visual.tone === "active",
          isFetching: !!query?.isFetching,
          isLoading: !!query?.isLoading,
          errorMessage: query?.isError ? commandErrorMessage(query.error) : null,
        };
      }),
    [querySubs, queries, temp],
  );
  const tempRow = allRowsWithTemp.find((row) => row.isTemp) ?? null;
  const allRows = useMemo(() => allRowsWithTemp.filter((row) => !row.isTemp), [allRowsWithTemp]);

  // Header counts use each pipeline's latest run, the same "active" / "error"
  // tones that paint the row badges, so a count always matches visible badges.
  const runningCount = allRows.filter(isRunningRow).length;
  const failedCount = allRows.filter(isFailedRow).length;

  function changeSort(next: BoardSort) {
    setSort(next);
    saveBoardSort(next);
  }
  const sortRef = useRef(sort);
  sortRef.current = sort;
  const shownOrderRef = useRef<string[]>([]);
  // Reordering works in any sort: it starts from the order on screen and
  // switches the sort to Manual.
  const { manualOrder, pipelineDrag, reorderPipeline } = usePipelineManualOrder(subscriptions, rootEl, {
    seedOrder: () => (sortRef.current === "manual" ? null : shownOrderRef.current),
    onReorder: () => {
      if (sortRef.current !== "manual") changeSort("manual");
    },
  });
  const sortedRows = useMemo(() => sortBoardRows(allRows, sort, manualOrder), [allRows, sort, manualOrder]);
  shownOrderRef.current = sortedRows.map((row) => row.key);
  const watchedRows = useMemo(() => filterBoardRows(sortedRows, statusFilter), [sortedRows, statusFilter]);
  const boardRows = useMemo(() => (tempRow ? [tempRow, ...watchedRows] : watchedRows), [tempRow, watchedRows]);
  const canReorder = watchedRows.length > 1;

  // Before the user focuses a row, the target is a running pipeline, else the first one with runs.
  const defaultRow = watchedRows.find(isRunningRow) ?? watchedRows.find((row) => row.latest) ?? boardRows[0];
  const targetKeyRef = useRef<string | null>(null);
  const heldRow = holdTarget ? allRowsWithTemp.find(({ key }) => key === targetKeyRef.current) : undefined;
  const targetRow = boardRows.find(({ key }) => key === activeKey) ?? heldRow ?? boardRows.find(({ key }) => key === shownKey) ?? defaultRow;
  // The tab stop must be a row on screen, which a held target may not be.
  const rovingKey = (targetRow && boardRows.includes(targetRow) ? targetRow : defaultRow)?.key;
  useEffect(() => {
    targetKeyRef.current = targetRow?.key ?? null;
  }, [targetRow]);

  const targetSub = targetRow?.sub;
  const targetIsTemp = !!targetRow?.isTemp;
  const targetLatest = targetRow?.latest;
  useEffect(() => {
    onTargetChange?.(targetSub ? { sub: targetSub, isTemp: targetIsTemp, latest: targetLatest } : null);
  }, [targetSub, targetIsTemp, targetLatest, onTargetChange]);

  // Focus a requested row once it is rendered, and the neighbour of a removed row.
  const handledNonce = useRef<number | null>(null);
  const pendingFocusKey = useRef<string | null>(null);
  useEffect(() => {
    if (!focusRequest || handledNonce.current === focusRequest.nonce) return;
    const header = findBoardHeader(rootEl, focusRequest.key);
    if (!header) return;
    handledNonce.current = focusRequest.nonce;
    header.focus();
  }, [focusRequest, rootEl, boardRows]);
  useLayoutEffect(() => {
    const key = pendingFocusKey.current;
    if (key === null) return;
    const header = findBoardHeader(rootEl, key);
    if (!header) return;
    pendingFocusKey.current = null;
    header.focus();
  }, [boardRows, rootEl]);

  const lastUpdated = queries.reduce((latest, query) => Math.max(latest, query.dataUpdatedAt ?? 0), 0);
  const refreshing = queries.some((query) => query.isFetching);

  function toggle(key: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleStatusFilter(next: Exclude<BoardStatusFilter, null>) {
    setStatusFilter((current) => (current === next ? null : next));
  }

  // The pipeline headers form one roving tab stop: arrows / J K move between
  // them, Q / W / D act on the focused pipeline and Delete unwatches it, so Tab
  // reaches the board once instead of twice per pipeline.
  function onHeaderKeyDown(event: KeyboardEvent<HTMLButtonElement>, row: BoardRowData) {
    const index = boardRows.findIndex(({ key }) => key === row.key);
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      event.stopPropagation();
      const target = boardRows[index + (event.key === "ArrowUp" ? -1 : 1)];
      if (canReorder && !row.isTemp && target && !target.isTemp) reorderPipeline(row.key, target.key, true);
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const headers = Array.from(rootEl?.querySelectorAll<HTMLElement>("[data-board-header]") ?? []);
    const current = headers.indexOf(event.currentTarget);
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const move =
      key === "ArrowDown" || key === "j" ? current + 1
        : key === "ArrowUp" || key === "k" ? current - 1
          : key === "Home" ? 0
            : key === "End" ? headers.length - 1
              : null;
    if (move !== null) {
      event.preventDefault();
      event.stopPropagation();
      headers[move]?.focus();
      return;
    }
    const action =
      key === "q" ? onQueue
        : key === "d" ? onShowDefinition
          : key === "w" ? onToggleWatch
            : key === "Delete" ? () => onRemove(row.sub, row.isTemp)
              : null;
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    // Watching a temporary row keeps it focused; unwatching or dismissing moves to a neighbour.
    if (key === "Delete" || (key === "w" && !row.isTemp)) {
      pendingFocusKey.current = (boardRows[index + 1] ?? boardRows[index - 1])?.key ?? null;
    } else if (key === "w") {
      pendingFocusKey.current = row.key;
    }
    action();
  }

  // focusPrimaryGrid() targets a single [data-primary-grid] element, so the
  // marker must sit on the grid holding the selected run; otherwise returning
  // from the detail panel strands focus on a different pipeline. Prefer the
  // expanded grid that contains the selection, falling back to the first
  // expanded grid when nothing is selected there.
  const primaryGridKey = useMemo(() => {
    const expandedRows = boardRows.filter(({ key }) => expanded.has(key));
    if (selectedBuildId != null) {
      const withSelection = expandedRows.find(({ runs }) => runs.some((run) => run.buildId === selectedBuildId));
      if (withSelection) return withSelection.key;
    }
    return expandedRows[0]?.key ?? null;
  }, [boardRows, expanded, selectedBuildId]);

  // The Agent panel follows the focused pipeline (its latest run) until a run's
  // details are opened, which publish their own run.
  usePublishAgentSubject(
    selectedBuildId != null
      ? undefined
      : targetLatest
        ? pipelineRunSubject(targetLatest, targetLatest.organizationId, targetLatest.projectId)
        : null,
  );

  if (boardRows.length === 0 && orgSubscriptions.length === 0) {
    return (
      emptyContent ?? (
        <div className="flex h-full flex-col items-center justify-center rounded-md border border-dashed border-border bg-card px-6 py-10 text-center">
          <p className="text-sm font-medium">No watched pipelines yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Pick a project and pipeline above, then press <span className="font-medium">Watch</span> to track its
            run history here.
          </p>
        </div>
      )
    );
  }

  const toolbarControls = (
    <PipelineBoardToolbar
      sort={sort}
      onSortChange={changeSort}
      onRefresh={() => queries.forEach((query) => void query.refetch())}
      lastUpdated={lastUpdated}
      refreshing={refreshing}
    />
  );

  return (
    <div
      ref={setRootEl}
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-md border border-border bg-card"
    >
      {toolbarSlot ? createPortal(toolbarControls, toolbarSlot) : toolbarControls}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {boardRows.map((row) => (
          <PipelineBoardRow
            key={row.key}
            row={row}
            isOpen={expanded.has(row.key)}
            isRoving={row.key === rovingKey}
            drag={canReorder && !row.isTemp ? pipelineDrag(row.key) : undefined}
            showSpark={showSpark}
            wideColumns={wideColumns}
            isPrimary={row.key === primaryGridKey}
            selectedBuildId={selectedBuildId}
            onToggle={() => toggle(row.key)}
            onFocus={() => {
              setActiveKey(row.key);
              onFocusPipeline?.();
            }}
            onKeyDown={(event) => onHeaderKeyDown(event, row)}
            onRemove={() => onRemove(row.sub, row.isTemp)}
            onSelectRun={onSelectRun}
          />
        ))}
        {watchedRows.length === 0 && orgSubscriptions.length > 0 ? (
          <div className="px-3 py-6 text-center text-sm text-muted-foreground">
            No watched pipelines match.{" "}
            <button type="button" onClick={() => setStatusFilter(null)} className="text-link hover:underline">
              Clear filter
            </button>
          </div>
        ) : null}
      </div>
      <PipelineBoardStatus
        count={orgSubscriptions.length}
        runningCount={runningCount}
        failedCount={failedCount}
        statusFilter={statusFilter}
        onToggleStatusFilter={toggleStatusFilter}
        approvalCount={approvalCount}
        approvalsOpen={approvalsOpen}
        onToggleApprovals={onToggleApprovals}
        runSelected={selectedBuildId != null}
      />
    </div>
  );
}
