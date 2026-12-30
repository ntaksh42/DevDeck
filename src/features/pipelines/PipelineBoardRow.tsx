import { ChevronDown, ChevronRight, GitBranch, GripVertical, Loader2, X } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import type { PipelineRunProgress, PipelineRunSummary } from "@/lib/azdoCommands";
import type { ColumnDragProps } from "@/lib/columnDrag";
import { formatDate, formatRelativeDate } from "@/lib/utils";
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
  /** A pipeline picked in the header but not watched: shown first, dashed, until watched or dismissed. */
  isTemp: boolean;
  runs: PipelineRunSummary[];
  latest: PipelineRunSummary | undefined;
  visual: RunVisual;
  /** The stage of a running run, once known. */
  progress: PipelineRunProgress | null;
  isRunning: boolean;
  isLoading: boolean;
  isFetching: boolean;
  errorMessage?: string | null;
  /** The runs listed when expanded: `runs`, or those matching the run filters. */
  history: { runs: PipelineRunSummary[]; isFiltered: boolean; isLoading: boolean; errorMessage: string | null };
};

/** One pipeline on the Watched pipelines board: a header button and, when expanded, its runs. */
export function PipelineBoardRow({
  row,
  isOpen,
  isRoving,
  drag,
  showSpark,
  wideColumns,
  isPrimary,
  selectedBuildId,
  onToggle,
  onFocus,
  onKeyDown,
  onRemove,
  onSelectRun,
  onEditBranch,
  branchEditor,
}: {
  row: BoardRowData;
  isOpen: boolean;
  isRoving: boolean;
  drag: ColumnDragProps | undefined;
  showSpark: boolean;
  wideColumns: boolean;
  isPrimary: boolean;
  selectedBuildId: number | null;
  onToggle: () => void;
  onFocus: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onRemove: () => void;
  onSelectRun: (selection: RunSelection) => void;
  onEditBranch: () => void;
  /** The branch form, while it is open for this row. */
  branchEditor: ReactNode;
}) {
  const { sub, key, runs, latest, visual, isRunning, isTemp, history } = row;
  // Shown for the row the keys act on and the row under the pointer; the space stays, so nothing moves.
  const actionClass = `shrink-0 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground ${
    isRoving ? "" : "opacity-0 group-hover/row:opacity-100"
  }`;
  return (
    <div
      className={`border-b border-border last:border-b-0 ${isTemp ? "bg-muted/40 p-1" : ""}`}
      data-board-row={key}
      data-temp-row={isTemp ? "true" : undefined}
    >
      <div
        {...drag?.cell}
        className={`group/row flex items-center gap-2 border-l-2 px-2 py-1.5 hover:bg-muted/40 data-[drop-target=true]:ring-1 data-[drop-target=true]:ring-inset data-[drop-target=true]:ring-primary ${
          isTemp
            ? "rounded-md border border-dashed border-muted-foreground/60"
            : isRunning
              ? "border-l-info bg-info/10"
              : "border-l-transparent"
        }`}
      >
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
          aria-keyshortcuts={isTemp ? "Q W D Delete" : "Q W D B Delete Alt+ArrowUp Alt+ArrowDown"}
          aria-description={
            isTemp
              ? "Not watched. Press W to watch, Q to queue a run, D for its definition, Delete to dismiss."
              : "Q queues a run, W stops watching, D shows its definition, B chooses the branch that decides the state, Alt+Up / Down reorders."
          }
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
          <span className="truncate text-sm font-medium group-focus:underline" title={sub.definitionName}>
            {sub.definitionName}
          </span>
          <span className="truncate text-xs text-muted-foreground" title={sub.projectName}>
            {sub.projectName}
          </span>
          {sub.branch ? (
            <span
              className="inline-flex max-w-[9rem] shrink-0 items-center gap-1 rounded border border-border bg-card px-1 font-mono text-2xs text-foreground"
              title={`State of ${sub.branch} only (B to change)`}
            >
              <GitBranch className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{sub.branch}</span>
            </span>
          ) : latest?.sourceBranch ? (
            <span
              className="hidden max-w-[9rem] truncate font-mono text-2xs text-muted-foreground md:inline"
              title={`${shortBranch(latest.sourceBranch)}${latest.buildNumber ? ` · #${latest.buildNumber}` : ""}`}
            >
              {shortBranch(latest.sourceBranch)}
            </span>
          ) : null}
          {isTemp ? (
            <span className="shrink-0 rounded border border-dashed border-muted-foreground/60 px-1.5 text-2xs text-muted-foreground">
              Not watched · W to watch
            </span>
          ) : null}
          {drag ? (
            <span className="invisible ml-auto shrink-0 rounded bg-muted px-1 font-mono text-3xs text-muted-foreground group-focus:visible">
              Alt+↑/↓
            </span>
          ) : null}
        </button>
        {history.isFiltered && !history.isLoading && !history.errorMessage ? (
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground" title="Runs that match the filter">
            {history.runs.length}{history.runs.length >= RUN_LIST_LIMIT ? "+" : ""} {history.runs.length === 1 ? "match" : "matches"}
          </span>
        ) : null}
        {row.isFetching ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
        ) : null}
        {showSpark ? (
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
        ) : null}
        {row.progress ? <StageProgress progress={row.progress} /> : null}
        {latest?.queueTime ? (
          <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline" title={formatDate(latest.queueTime)}>
            {formatRelativeDate(latest.queueTime)}
          </span>
        ) : null}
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
        {isTemp ? null : (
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
        )}
        <button
          type="button"
          onClick={onRemove}
          tabIndex={-1}
          title={isTemp ? "Dismiss (Delete)" : "Remove from watched pipelines (Delete)"}
          aria-label={isTemp ? `Dismiss ${sub.definitionName}` : `Remove ${sub.definitionName} from watched pipelines`}
          className={actionClass}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {branchEditor}

      {isOpen ? (
        history.isLoading ? (
          <div className="px-3 py-2 text-center text-xs text-muted-foreground">Loading runs…</div>
        ) : history.errorMessage && history.runs.length === 0 ? (
          <div role="alert" className="px-3 py-2 text-center text-xs text-destructive">
            {history.errorMessage}
          </div>
        ) : history.runs.length === 0 ? (
          <div className="px-3 py-2 text-center text-xs text-muted-foreground">{history.isFiltered ? "No runs match the filter." : "No runs yet."}</div>
        ) : (
          <PipelineRunsGrid
            label={`${sub.definitionName} runs`}
            runs={history.runs}
            definitionId={sub.definitionId}
            selectedBuildId={selectedBuildId}
            isPrimary={isPrimary}
            wide={wideColumns}
            onSelectRun={onSelectRun}
          />
        )
      ) : null}
    </div>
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
