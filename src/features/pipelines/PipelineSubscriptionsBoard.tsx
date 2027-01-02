import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePublishAgentSubject } from "@/components/agent/agentSubject";
import type { PipelineRunSummary } from "@/lib/azdoCommands";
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
import { PipelineBranchEditor } from "./PipelineBranchEditor";
import { PipelineBoardStatus, PipelineBoardToolbar } from "./PipelineBoardChrome";
import { type BoardRowData, PipelineBoardRow } from "./PipelineBoardRow";
import type { RunSelection } from "./PipelineRunsGrid";
import {
  subscriptionKey,
  type PipelineSubscription,
} from "./pipelineSubscriptionsStorage";
import { boardColumns } from "./pipelineBoardColumns";
import { useElementWidth } from "@/lib/useElementWidth";
import { usePipelineBoardRows } from "./usePipelineBoardRows";
import { usePipelineManualOrder } from "./usePipelineManualOrder";

// Panel width at which the extra run columns fit.
const WIDE_COLUMNS_MIN_WIDTH = 900;

/** The pipeline the view's actions (Queue run, Definition, preview) apply to. */
export type BoardTarget = {
  sub: PipelineSubscription;
  latest: PipelineRunSummary | undefined;
};

export function PipelineSubscriptionsBoard({
  organizationId,
  subscriptions,
  focusRequest = null,
  shownKey = null,
  selectedBuildId,
  filters = NO_RUN_FILTERS,
  emptyContent,
  onSelectRun,
  onTargetChange,
  onFocusPipeline,
  onRemove,
  onQueue,
  onShowDefinition,
  onSetBranch,
  toolbarSlot,
  holdTarget = false,
}: {
  organizationId: string;
  subscriptions: PipelineSubscription[];
  /** Moves focus to this row's header; a new nonce repeats the request. */
  focusRequest?: { key: string; nonce: number } | null;
  /** The pipeline of the run in the preview: the target until a row has had focus. */
  shownKey?: string | null;
  selectedBuildId: number | null;
  filters?: PipelineRunFilters;
  /** Shown instead of the default hint when nothing is watched. */
  emptyContent?: ReactNode;
  onSelectRun: (selection: RunSelection) => void;
  /** Reports the focused pipeline (before any focus: a running one, else the first) and its latest run. */
  onTargetChange?: (target: BoardTarget | null) => void;
  /** A pipeline header received focus: the preview goes back to following it. */
  onFocusPipeline?: () => void;
  /** W or Delete on a row, or its ✕. */
  onRemove: (sub: PipelineSubscription) => void;
  onQueue?: () => void;
  onShowDefinition?: () => void;
  /** The branch whose newest run decides a pipeline's state; `undefined` for every branch. */
  onSetBranch?: (sub: PipelineSubscription, branch: string | undefined) => void;
  /** Dock tab-band element that receives the Sort select and refresh button. */
  toolbarSlot?: HTMLElement | null;
  /** A form is open for the target: polls and filters must not move it to another pipeline. */
  holdTarget?: boolean;
}) {
  // Pipelines list their newest runs from the start; these hold the exceptions.
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const [showAll, setShowAll] = useState<Set<string>>(() => new Set());
  const [activeKey, setActiveKey] = useState<string | null>(null);
  // The row whose branch form is open.
  const [branchKey, setBranchKey] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<BoardStatusFilter>(null);
  const [sort, setSort] = useState<BoardSort>(() => loadBoardSort());
  const [rootEl, setRootEl] = useState<HTMLElement | null>(null);
  const width = useElementWidth(rootEl);
  const columns = boardColumns(width);
  const wideColumns = width >= WIDE_COLUMNS_MIN_WIDTH;

  const orgSubscriptions = useMemo(
    () => subscriptions.filter((sub) => sub.organizationId === organizationId),
    [subscriptions, organizationId],
  );
  // Drop the run list state of subscriptions that no longer exist, so a
  // pipeline watched again starts with its newest runs.
  useEffect(() => {
    const liveKeys = new Set(orgSubscriptions.map((sub) => subscriptionKey(sub.organizationId, sub.projectId, sub.definitionId)));
    const prune = (prev: Set<string>) => {
      const next = new Set([...prev].filter((key) => liveKeys.has(key)));
      return next.size === prev.size ? prev : next;
    };
    setFolded(prune);
    setShowAll(prune);
  }, [orgSubscriptions]);

  const isOpen = (key: string) => !folded.has(key);
  const { rows: allRows, lastUpdated, refreshing, refresh, refreshHistory } = usePipelineBoardRows({
    organizationId,
    subs: orgSubscriptions,
    open: isOpen,
    showAll,
    filters,
  });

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
  const boardRows = useMemo(() => filterBoardRows(sortedRows, statusFilter), [sortedRows, statusFilter]);
  const canReorder = boardRows.length > 1;

  // Before the user focuses a row, the target is a running pipeline, else the first one with runs.
  const defaultRow = boardRows.find(isRunningRow) ?? boardRows.find((row) => row.latest) ?? boardRows[0];
  const targetKeyRef = useRef<string | null>(null);
  const heldRow = holdTarget ? allRows.find(({ key }) => key === targetKeyRef.current) : undefined;
  const targetRow = boardRows.find(({ key }) => key === activeKey) ?? heldRow ?? boardRows.find(({ key }) => key === shownKey) ?? defaultRow;
  // The tab stop must be a row on screen, which a held target may not be.
  const rovingKey = (targetRow && boardRows.includes(targetRow) ? targetRow : defaultRow)?.key;
  useEffect(() => {
    targetKeyRef.current = targetRow?.key ?? null;
  }, [targetRow]);

  const targetSub = targetRow?.sub;
  const targetLatest = targetRow?.latest;
  useEffect(() => {
    onTargetChange?.(targetSub ? { sub: targetSub, latest: targetLatest } : null);
  }, [targetSub, targetLatest, onTargetChange]);

  // Focus a requested row once it is rendered, and the neighbour of a removed row.
  const handledNonce = useRef<number | null>(null);
  const pendingFocusKey = useRef<string | null>(null);
  useEffect(() => {
    if (!focusRequest || handledNonce.current === focusRequest.nonce) return;
    const header = findBoardHeader(rootEl, focusRequest.key);
    if (!header) {
      // The status filter must not hide the row that was asked for.
      if (allRows.some((row) => row.key === focusRequest.key)) setStatusFilter(null);
      return;
    }
    handledNonce.current = focusRequest.nonce;
    // A pipeline just added moves once its runs load.
    pendingFocusKey.current = focusRequest.key;
    header.focus();
  }, [focusRequest, rootEl, boardRows, allRows]);
  useLayoutEffect(() => {
    const key = pendingFocusKey.current;
    if (key === null) return;
    // Loading runs can move the row once more, or hide it, and a moved element loses the focus.
    const isLoading = !!allRows.find((row) => row.key === key)?.isLoading;
    const header = findBoardHeader(rootEl, key) ?? (isLoading ? null : findBoardHeader(rootEl, rovingKey ?? ""));
    if (!header) return;
    if (!isLoading) pendingFocusKey.current = null;
    if (document.activeElement === document.body) header.focus();
  }, [boardRows, rootEl]); // eslint-disable-line react-hooks/exhaustive-deps

  function toggle(key: string) {
    if (folded.has(key)) refreshHistory(key);
    else setShowAll((prev) => new Set([...prev].filter((other) => other !== key)));
    setFolded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function closeBranchEditor(key: string) {
    setBranchKey(null);
    findBoardHeader(rootEl, key)?.focus();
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
      if (canReorder && target) reorderPipeline(row.key, target.key, true);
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
          : key === "b" ? () => setBranchKey(row.key)
            : key === "w" || key === "Delete" ? () => onRemove(row.sub)
              : null;
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    // Unwatching moves to a neighbour.
    if (key === "Delete" || key === "w") {
      pendingFocusKey.current = (boardRows[index + 1] ?? boardRows[index - 1])?.key ?? null;
    }
    action();
  }

  // focusPrimaryGrid() and the pane keys target a single [data-primary-grid]
  // element: the grid holding the selected run, so returning from the detail
  // panel does not strand focus on a different pipeline, else the runs of the
  // pipeline the actions are about.
  const primaryGridKey = useMemo(() => {
    const openRows = boardRows.filter(({ key }) => !folded.has(key));
    const withSelection = openRows.find(({ history }) => history.runs.some((run) => run.buildId === selectedBuildId));
    return (withSelection ?? openRows.find(({ key }) => key === rovingKey))?.key ?? null;
  }, [boardRows, folded, selectedBuildId, rovingKey]);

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
            Use <span className="font-medium">Add pipeline</span> above to track a pipeline's run history here.
          </p>
        </div>
      )
    );
  }

  const toolbarControls = (
    <PipelineBoardToolbar
      sort={sort}
      onSortChange={changeSort}
      onRefresh={refresh}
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
      <div className="min-h-0 flex-1 scroll-pt-6 overflow-y-auto">
        <div
          aria-hidden="true"
          data-board-columns="true"
          style={{ gridTemplateColumns: columns.template }}
          className="sticky top-0 z-[1] grid items-center gap-2 border-b border-l-2 border-border border-l-transparent bg-muted px-2 py-0.5 text-3xs font-semibold uppercase tracking-wide text-muted-foreground"
        >
          <span>Pipeline</span>
          {columns.showBranch ? <span>Branch</span> : null}
          <span>Stage</span>
          {columns.showSpark ? <span>Runs</span> : null}
          <span>Last</span>
          <span>State</span>
          <span />
        </div>
        {boardRows.map((row) => (
          <PipelineBoardRow
            key={row.key}
            row={row}
            isOpen={isOpen(row.key)}
            showAll={showAll.has(row.key)}
            isRoving={row.key === rovingKey}
            drag={canReorder ? pipelineDrag(row.key) : undefined}
            columns={columns}
            wideColumns={wideColumns}
            isPrimary={row.key === primaryGridKey}
            selectedBuildId={selectedBuildId}
            onToggle={() => toggle(row.key)}
            onFocus={() => {
              setActiveKey(row.key);
              onFocusPipeline?.();
            }}
            onKeyDown={(event) => onHeaderKeyDown(event, row)}
            onRemove={() => onRemove(row.sub)}
            onSelectRun={onSelectRun}
            onShowAll={() => setShowAll((prev) => new Set(prev).add(row.key))}
            onEnterRuns={() => setActiveKey(row.key)}
            onEditBranch={() => setBranchKey(row.key)}
            branchEditor={
              branchKey === row.key ? (
                <PipelineBranchEditor
                  sub={row.sub}
                  onSave={(branch) => {
                    pendingFocusKey.current = row.key;
                    setBranchKey(null);
                    onSetBranch?.(row.sub, branch);
                  }}
                  onClose={() => closeBranchEditor(row.key)}
                />
              ) : null
            }
          />
        ))}
        {boardRows.length === 0 && orgSubscriptions.length > 0 ? (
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
        runSelected={selectedBuildId != null}
      />
    </div>
  );
}
