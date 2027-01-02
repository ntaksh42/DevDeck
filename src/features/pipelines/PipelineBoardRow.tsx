import { ChevronDown, ChevronRight, GitBranch, GripVertical, Loader2, X } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import type { PipelineRunProgress, PipelineRunSummary } from "@/lib/azdoCommands";
import type { ColumnDragProps } from "@/lib/columnDrag";
import { formatDate, formatRelativeDate } from "@/lib/utils";
import { type BoardColumns, PEEK_RUN_COUNT } from "./pipelineBoardColumns";
import { PipelineHistorySpark } from "./PipelineHistorySpark";
import { RunBadge } from "./PipelineRunBadge";
import { PipelineRunsGrid, type RunSelection } from "./PipelineRunsGrid";
import { shortBranch, type RunVisual } from "./pipelineStatus";
import type { PipelineSubscription } from "./pipelineSubscriptionsStorage";

/** The backend returns at most this many runs of a pipeline (`RUN_LIST_TOP`). */
const RUN_LIST_LIMIT = 50;

export type BoardRowData = {
  sub: PipelineSubscription;
  key: string;
  runs: PipelineRunSummary[];
  latest: PipelineRunSummary | undefined;
  visual: RunVisual;
  /** The stage of a running run, once known. */
  progress: PipelineRunProgress | null;
  isRunning: boolean;
  isLoading: boolean;
  isFetching: boolean;
  errorMessage?: string | null;
  /** The runs listed under the row: `runs`, or those matching the run filters. */
  history: { runs: PipelineRunSummary[]; isFiltered: boolean; isLoading: boolean; errorMessage: string | null };
};

/** One pipeline on the Watched pipelines board: its row of columns and its newest runs. */
export function PipelineBoardRow({
  row,
  isOpen,
  showAll,
  isRoving,
  drag,
  columns,
  wideColumns,
  isPrimary,
  selectedBuildId,
  onToggle,
  onFocus,
  onKeyDown,
  onRemove,
  onSelectRun,
  onShowAll,
  onEnterRuns,
  onEditBranch,
  branchEditor,
}: {
  row: BoardRowData;
  isOpen: boolean;
  /** Every run is listed, not only the newest ones. */
  showAll: boolean;
  isRoving: boolean;
  drag: ColumnDragProps | undefined;
  columns: BoardColumns;
  wideColumns: boolean;
  isPrimary: boolean;
  selectedBuildId: number | null;
  onToggle: () => void;
  onFocus: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onRemove: () => void;
  onSelectRun: (selection: RunSelection) => void;
  onShowAll: () => void;
  /** Focus reached one of the listed runs: the view's actions follow this pipeline. */
  onEnterRuns: () => void;
  onEditBranch: () => void;
  /** The branch form, while it is open for this row. */
  branchEditor: ReactNode;
}) {
  const { sub, key, runs, latest, visual, isRunning, history } = row;
  // Shown for the row the keys act on and the row under the pointer; the space stays, so nothing moves.
  const actionClass = `shrink-0 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground ${
    isRoving ? "" : "opacity-0 group-hover/row:opacity-100"
  }`;
  // The selected run stays listed when newer ones push it past the newest few.
  const listedRuns = showAll
    ? history.runs
    : history.runs.filter((run, index) => index < PEEK_RUN_COUNT || run.buildId === selectedBuildId);
  const hiddenCount = history.runs.length - listedRuns.length;
  // A pipeline watched on one branch lists that branch until asked for the rest.
  // Its full list is another query, so no listed run is sure to stay.
  const showsAllBranches = !!sub.branch && !showAll && !history.isFiltered;
  const showMoreLabel = showsAllBranches ? "Show all branches" : hiddenCount > 0 ? `Show ${hiddenCount} more` : null;
  return (
    <div className="border-b border-border last:border-b-0" data-board-row={key}>
      <div
        {...drag?.cell}
        data-board-summary="true"
        style={{ gridTemplateColumns: columns.template }}
        className={`group/row grid items-center gap-2 border-l-2 px-2 py-1.5 hover:bg-muted/40 data-[drop-target=true]:ring-1 data-[drop-target=true]:ring-inset data-[drop-target=true]:ring-primary ${
          isRunning ? "border-l-info bg-info/10" : "border-l-transparent"
        }`}
      >
        <div className="flex min-w-0 items-center gap-1">
          <button
            {...drag?.handle}
            type="button"
            onClick={onToggle}
            onFocus={onFocus}
            onKeyDown={onKeyDown}
            tabIndex={isRoving ? 0 : -1}
            data-board-header={key}
            data-grid-focus-fallback={isRoving ? "true" : undefined}
            aria-expanded={isOpen}
            aria-keyshortcuts="Q W D B Delete Alt+ArrowUp Alt+ArrowDown"
            aria-description="Q queues a run, W stops watching, D shows its definition, B chooses the branch that decides the state, Alt+Up / Down reorders."
            className={`group flex min-w-0 flex-1 items-center gap-2 text-left focus:outline-none ${drag ? "cursor-grab" : ""}`}
          >
            {drag ? (
              <span title="Drag or press Alt + Up / Down to reorder">
                <GripVertical
                  className="h-4 w-4 shrink-0 text-muted-foreground opacity-30 group-hover:opacity-100 group-focus:opacity-100"
                  aria-hidden="true"
                />
              </span>
            ) : null}
            {isOpen ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
            <span className="max-w-full shrink-0 truncate text-sm font-medium group-focus:underline" title={sub.definitionName}>
              {sub.definitionName}
            </span>
            <span className="min-w-0 truncate text-xs text-muted-foreground" title={sub.projectName}>
              {sub.projectName}
            </span>
          </button>
          {!columns.showBranch && sub.branch ? <BranchMark branch={sub.branch} /> : null}
          {history.isFiltered && !history.isLoading && !history.errorMessage ? (
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground" title="Runs that match the filter">
              {history.runs.length}{history.runs.length >= RUN_LIST_LIMIT ? "+" : ""} {history.runs.length === 1 ? "match" : "matches"}
            </span>
          ) : null}
          {row.isFetching ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
          ) : null}
        </div>
        {columns.showBranch ? (
          <span className="flex min-w-0">
            {sub.branch ? (
              <BranchMark branch={sub.branch} />
            ) : latest?.sourceBranch ? (
              <span
                className="truncate font-mono text-2xs text-muted-foreground"
                title={`${shortBranch(latest.sourceBranch)}${latest.buildNumber ? ` · #${latest.buildNumber}` : ""}`}
              >
                {shortBranch(latest.sourceBranch)}
              </span>
            ) : null}
          </span>
        ) : null}
        <span className="flex min-w-0">
          {row.progress ? <StageProgress progress={row.progress} /> : <span className="text-xs text-muted-foreground">—</span>}
        </span>
        {columns.showSpark ? (
          <span className="flex min-w-0">
            <PipelineHistorySpark
              runs={runs}
              onSelect={(cell) => {
                const run = runs.find((candidate) => candidate.buildId === cell.buildId);
                if (!run) return;
                if (!isOpen) onToggle();
                onSelectRun({
                  organizationId: run.organizationId,
                  projectId: run.projectId,
                  definitionId: sub.definitionId,
                  buildId: run.buildId,
                });
              }}
            />
          </span>
        ) : null}
        <span className="truncate text-xs text-muted-foreground" title={latest?.queueTime ? formatDate(latest.queueTime) : undefined}>
          {latest?.queueTime ? formatRelativeDate(latest.queueTime) : "—"}
        </span>
        <span className="flex min-w-0">
          {row.errorMessage ? (
            <span
              className="shrink-0 rounded border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 text-2xs font-medium text-destructive"
              title={row.errorMessage}
            >
              Error
            </span>
          ) : (
            <RunBadge visual={visual} label={latest ? undefined : row.isLoading ? "Loading…" : "No runs"} />
          )}
        </span>
        <span className="flex justify-end">
          <button
            type="button"
            onClick={onEditBranch}
            tabIndex={-1}
            title="Choose the branch that decides the state (B)"
            aria-label={`Branch for ${sub.definitionName}`}
            className={actionClass}
          >
            <GitBranch className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onRemove}
            tabIndex={-1}
            title="Remove from watched pipelines (W, Delete)"
            aria-label={`Remove ${sub.definitionName} from watched pipelines`}
            className={actionClass}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </span>
      </div>

      {branchEditor}

      {isOpen ? (
        history.isLoading ? (
          <div className="px-3 py-2 text-center text-xs text-muted-foreground">Loading runs…</div>
        ) : history.errorMessage && history.runs.length === 0 ? (
          <div role="alert" className="px-3 py-2 text-center text-xs text-destructive">
            {history.errorMessage}
          </div>
        ) : (
          <div
            onFocus={onEnterRuns}
          >
            {history.runs.length === 0 ? (
              <div className="px-3 py-2 text-center text-xs text-muted-foreground">{history.isFiltered ? "No runs match the filter." : "No runs yet."}</div>
            ) : (
              <PipelineRunsGrid
                label={`${sub.definitionName} runs`}
                runs={listedRuns}
                definitionId={sub.definitionId}
                selectedBuildId={selectedBuildId}
                isPrimary={isPrimary}
                inTabOrder={isRoving}
                showHeader={showAll}
                wide={wideColumns}
                onSelectRun={onSelectRun}
              />
            )}
            {showMoreLabel ? (
              <button
                type="button"
                tabIndex={isRoving ? 0 : -1}
                onClick={(event) => {
                  // The button goes away: leave the focus on the last listed
                  // run, or on the pipeline when the list is replaced.
                  const rows = event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="row"]');
                  const kept = showsAllBranches ? undefined : rows?.[rows.length - 1];
                  (kept ?? event.currentTarget.closest("[data-board-row]")?.querySelector<HTMLElement>("[data-board-header]"))?.focus();
                  onShowAll();
                }}
                className="w-full bg-muted/20 py-0.5 pl-8 text-left text-xs text-link hover:underline focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
              >
                {showMoreLabel}
              </button>
            ) : null}
          </div>
        )
      ) : null}
    </div>
  );
}

/** The one branch whose runs decide the row's state. */
function BranchMark({ branch }: { branch: string }) {
  return (
    <span
      className="inline-flex min-w-0 max-w-[6rem] items-center gap-1 rounded border border-border bg-card px-1 font-mono text-2xs text-foreground"
      title={`State of ${branch} only (B to change)`}
    >
      <GitBranch className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span className="truncate">{branch}</span>
    </span>
  );
}

/** `Deploy 2/3`: the stage a running run is in, or waits to start. */
function StageProgress({ progress }: { progress: PipelineRunProgress }) {
  const { stage, position, total, waiting } = progress;
  return (
    <span
      className={`inline-flex min-w-0 max-w-[12rem] items-center gap-1 text-xs ${waiting ? "text-warning" : "text-info"}`}
      title={`${waiting ? "Waiting to start" : "Running"} stage ${stage} (${position} of ${total})`}
    >
      <span className="truncate">{waiting ? `Waiting: ${stage}` : stage}</span>
      {total > 1 ? <span className="shrink-0 tabular-nums">{position}/{total}</span> : null}
    </span>
  );
}
