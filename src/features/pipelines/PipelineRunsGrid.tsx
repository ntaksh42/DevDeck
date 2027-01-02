import { memo, useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ExternalLink } from "lucide-react";
import type { PipelineRunSummary } from "@/lib/azdoCommands";
import { openExternalUrl } from "@/lib/openExternal";
import { focusPrimaryPreview, formatDate, formatRelativeDate } from "@/lib/utils";
import { useMinuteTick } from "@/lib/useMinuteTick";
import { reasonLabel } from "./pipelineBoard";
import { RunBadge } from "./PipelineRunBadge";
import { formatDuration, isInProgressStatus, pipelineRunVisual, shortBranch } from "./pipelineStatus";

export type RunSelection = {
  organizationId: string;
  projectId: string;
  definitionId: number;
  buildId: number;
};

// Narrow keeps the original six columns; wide (enough panel width) adds who
// queued the run and why.
const NARROW_COLUMNS = "grid-cols-[100px_92px_minmax(0,1fr)_64px_72px_28px]";
const WIDE_COLUMNS = "grid-cols-[104px_96px_minmax(100px,1fr)_110px_72px_88px_72px_28px]";

export function PipelineRunsGrid({
  label,
  runs,
  definitionId,
  selectedBuildId,
  isPrimary,
  inTabOrder = true,
  showHeader = true,
  wide,
  onSelectRun,
}: {
  label: string;
  runs: PipelineRunSummary[];
  definitionId: number;
  selectedBuildId: number | null;
  isPrimary: boolean;
  /** Only the focused pipeline's runs are a Tab stop. */
  inTabOrder?: boolean;
  /** Column names, left out above the few newest runs. */
  showHeader?: boolean;
  wide: boolean;
  onSelectRun: (selection: RunSelection) => void;
}) {
  // Keeps the "Queued" ages current: the rows themselves are memoized.
  const minute = useMinuteTick();

  // Roving tabindex: the selected run is the Tab entry point, falling back to
  // the first row when the selection is in another pipeline.
  const selectedRunIndex = runs.findIndex((run) => run.buildId === selectedBuildId);
  const tabbableRunIndex = selectedRunIndex >= 0 ? selectedRunIndex : 0;

  const onSelectRunRef = useRef(onSelectRun);
  onSelectRunRef.current = onSelectRun;
  const select = useCallback((run: PipelineRunSummary) => {
    onSelectRunRef.current({
      organizationId: run.organizationId,
      projectId: run.projectId,
      definitionId,
      buildId: run.buildId,
    });
  }, [definitionId]);

  // Arrow / j-k navigation across the run rows of one expanded pipeline.
  function handleRunKeyDown(event: ReactKeyboardEvent) {
    const target = event.target as HTMLElement;
    const rowEl = target.closest('[role="row"]') as HTMLElement | null;
    if (!rowEl) return;
    const grid = event.currentTarget as HTMLElement;
    const rowEls = Array.from(grid.querySelectorAll<HTMLElement>('[role="row"]'));
    const current = rowEls.indexOf(rowEl);

    // Ctrl/Cmd+Enter opens the focused run in the browser, mirroring the row's
    // Open button.
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && current >= 0) {
      event.preventDefault();
      event.stopPropagation();
      const run = runs[current];
      if (run?.webUrl) void openExternalUrl(run.webUrl).catch(() => {});
      return;
    }
    // Ignore the Open button and any other modified chords.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();

    let nextIndex = current;
    if (event.key === "ArrowDown" || key === "j") {
      nextIndex = Math.min(current + 1, rowEls.length - 1);
    } else if (event.key === "ArrowUp" || key === "k") {
      nextIndex = Math.max(current - 1, 0);
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = rowEls.length - 1;
    } else if (event.key === "Enter" && current >= 0) {
      // Open the run and move focus to its preview, as the footer hint promises.
      // (→ keeps skipping the read-only preview, like every other pane move.)
      event.preventDefault();
      event.stopPropagation();
      select(runs[current]);
      // The preview may only mount once the selection has rendered.
      queueMicrotask(focusPrimaryPreview);
      return;
    } else {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    rowEls[nextIndex]?.focus();
    if (runs[nextIndex] && nextIndex !== current) {
      select(runs[nextIndex]);
    }
  }

  return (
    <div
      role="grid"
      aria-label={label}
      data-primary-grid={isPrimary ? "true" : undefined}
      className="overflow-x-auto bg-muted/20 pl-6 outline-none"
      onKeyDown={handleRunKeyDown}
    >
      <div className={wide ? "min-w-[860px]" : "min-w-[420px]"}>
        {showHeader ? <div
          aria-hidden="true"
          className={`grid ${
            wide ? WIDE_COLUMNS : NARROW_COLUMNS
          } items-center gap-2 border-b border-border bg-muted/60 px-2 py-0.5 text-3xs font-semibold uppercase tracking-wide text-muted-foreground`}
        >
          <span>Status</span>
          <span>Build</span>
          <span>Branch</span>
          {wide ? <span>Requested by</span> : null}
          {wide ? <span>Reason</span> : null}
          <span>Queued</span>
          <span>Duration</span>
          <span />
        </div> : null}
        {runs.map((run, runIndex) => (
          <RunRow
            key={run.buildId}
            run={run}
            selected={run.buildId === selectedBuildId}
            tabbable={inTabOrder && runIndex === tabbableRunIndex}
            openTabbable={inTabOrder}
            wide={wide}
            minute={minute}
            onSelect={select}
          />
        ))}
      </div>
    </div>
  );
}

// Memoized: moving through the runs changes two rows, not the whole history.
const RunRow = memo(function RunRow({
  run,
  selected,
  tabbable,
  openTabbable,
  wide,
  onSelect,
}: {
  run: PipelineRunSummary;
  selected: boolean;
  tabbable: boolean;
  openTabbable: boolean;
  wide: boolean;
  /** Changes once a minute so the relative time is rendered again. */
  minute: number;
  onSelect: (run: PipelineRunSummary) => void;
}) {
  const inProgress = isInProgressStatus(run.status);
  const [, setTick] = useState(0);
  // Only a running run's duration ticks.
  useEffect(() => {
    if (!inProgress) return;
    const timer = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [inProgress]);
  const runVisual = pipelineRunVisual(run.status, run.result);
  return (
    <div
      role="row"
      tabIndex={tabbable ? 0 : -1}
      aria-selected={selected}
      onClick={() => onSelect(run)}
      className={`grid h-[28px] w-full cursor-pointer select-none ${
        wide ? WIDE_COLUMNS : NARROW_COLUMNS
      } items-center gap-2 border-b border-border/60 px-2 text-left text-sm outline-none last:border-b-0 focus:ring-2 focus:ring-inset focus:ring-ring ${
        selected ? "bg-secondary" : "hover:bg-muted/50"
      }`}
    >
      <RunBadge visual={runVisual} />
      <span className="truncate font-mono text-xs text-muted-foreground">
        {run.buildNumber ?? run.buildId}
      </span>
      <span className="truncate text-xs text-muted-foreground" title={run.sourceBranch ?? undefined}>
        {shortBranch(run.sourceBranch)}
      </span>
      {wide ? (
        <span className="truncate text-xs text-muted-foreground" title={run.requestedFor ?? undefined}>
          {run.requestedFor ?? "—"}
        </span>
      ) : null}
      {wide ? (
        <span className="truncate text-xs text-muted-foreground" title={run.reason ?? undefined}>
          {reasonLabel(run.reason)}
        </span>
      ) : null}
      <span
        className="truncate text-xs text-muted-foreground"
        title={run.queueTime ? formatDate(run.queueTime) : undefined}
      >
        {run.queueTime ? formatRelativeDate(run.queueTime) : "—"}
      </span>
      <span className="truncate text-xs tabular-nums text-muted-foreground">
        {formatDuration(
          run.startTime,
          run.finishTime ?? (inProgress ? new Date().toISOString() : null),
        )}
      </span>
      <button
        type="button"
        tabIndex={openTabbable ? 0 : -1}
        disabled={!run.webUrl}
        onClick={(event) => {
          event.stopPropagation();
          void openExternalUrl(run.webUrl).catch(() => {});
        }}
        title="Open run in browser"
        aria-label={`Open run ${run.buildNumber ?? run.buildId} in browser`}
        className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
      >
        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
});
