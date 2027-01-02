import { RefreshCw, X } from "lucide-react";
import { itemCount, ListStatusBar } from "@/components/ListStatusBar";
import type { BoardSort, BoardStatusFilter } from "./pipelineBoard";
import { RunningDot } from "./PipelineRunBadge";

const clockFormatter = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });

function formatClock(ms: number): string {
  return clockFormatter.format(
    new Date(ms),
  );
}

const PILL_BASE =
  "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-ring";

/** Sort select and refresh button, placed in the dock tab band when the host gives a slot. */
export function PipelineBoardToolbar({
  sort,
  onSortChange,
  onRefresh,
  lastUpdated,
  refreshing,
}: {
  sort: BoardSort;
  onSortChange: (sort: BoardSort) => void;
  onRefresh: () => void;
  lastUpdated: number;
  refreshing: boolean;
}) {
  return (
    <>
      <select
        value={sort}
        onChange={(event) => onSortChange(event.target.value as BoardSort)}
        aria-label="Sort pipelines"
        aria-description="Drag a pipeline or press Alt+Up / Down on it to reorder; the sort switches to Manual"
        title="Drag a pipeline or press Alt + Up / Down on it to reorder (switches to Manual)"
        className="h-5 rounded border border-input bg-field px-1 text-2xs outline-none focus:ring-2 focus:ring-ring"
      >
        <option value="status">Sort: Status</option>
        <option value="name">Sort: Name</option>
        <option value="lastRun">Sort: Last run</option>
        <option value="manual">Sort: Manual</option>
      </select>
      <button
        type="button"
        onClick={onRefresh}
        title={lastUpdated ? `Updated ${formatClock(lastUpdated)} — click to refresh` : "Refresh runs"}
        aria-label="Refresh runs"
        className="inline-flex h-5 items-center gap-1 rounded border border-border bg-card px-1.5 text-2xs text-muted-foreground hover:bg-secondary hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
      >
        <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
        {/* Clarify this refreshes pipeline runs (distinct from global Synced indicator). */}
        {lastUpdated ? <span className="hidden tabular-nums 2xl:inline">Runs {formatClock(lastUpdated)}</span> : null}
      </button>
    </>
  );
}

/** Key hint line and the shared status bar (counts, running / failed / approvals pills, ?). */
export function PipelineBoardStatus({
  count,
  runningCount,
  failedCount,
  statusFilter,
  onToggleStatusFilter,
  approvalCount,
  approvalsOpen,
  onToggleApprovals,
  runSelected,
}: {
  count: number;
  runningCount: number;
  failedCount: number;
  statusFilter: BoardStatusFilter;
  onToggleStatusFilter: (filter: Exclude<BoardStatusFilter, null>) => void;
  approvalCount: number;
  approvalsOpen: boolean;
  onToggleApprovals?: () => void;
  runSelected: boolean;
}) {
  return (
    <>
      <div className="shrink-0 truncate border-t border-border px-2 py-1 text-xs text-muted-foreground">
        {runSelected ? (
          <>
            <kbd className="font-mono">↑↓</kbd>/<kbd className="font-mono">J K</kbd> move ·{" "}
            <kbd className="font-mono">Enter</kbd> details · <kbd className="font-mono">Ctrl+Enter</kbd> open in
            browser · in details: <kbd className="font-mono">F</kbd> first failure ·{" "}
            <kbd className="font-mono">T</kbd> retry stage · <kbd className="font-mono">R</kbd> re-run ·{" "}
            <kbd className="font-mono">X</kbd> cancel
          </>
        ) : (
          <>
            On a pipeline: <kbd className="font-mono">Q</kbd> queue run · <kbd className="font-mono">W</kbd> watch ·{" "}
            <kbd className="font-mono">D</kbd> definition · <kbd className="font-mono">B</kbd> branch ·{" "}
            <kbd className="font-mono">Alt+↑↓</kbd> reorder
          </>
        )}
      </div>
      <ListStatusBar
        summary={[
          itemCount(count),
          runningCount > 0 || statusFilter === "running" ? (
            <button
              key="running"
              type="button"
              aria-pressed={statusFilter === "running"}
              onClick={() => onToggleStatusFilter("running")}
              title={`${runningCount} watched pipeline${runningCount === 1 ? "" : "s"} currently running — click to show only these`}
              className={`${PILL_BASE} bg-info/10 text-info ${statusFilter === "running" ? "ring-2 ring-blue-500" : ""}`}
            >
              <RunningDot />
              {runningCount} running
            </button>
          ) : null,
          failedCount > 0 || statusFilter === "failed" ? (
            <button
              key="failed"
              type="button"
              aria-pressed={statusFilter === "failed"}
              onClick={() => onToggleStatusFilter("failed")}
              title={`${failedCount} watched pipeline${failedCount === 1 ? "" : "s"} whose latest run failed — click to show only these`}
              className={`${PILL_BASE} bg-destructive/10 text-destructive ${
                statusFilter === "failed" ? "ring-2 ring-red-500" : ""
              }`}
            >
              <X className="h-3 w-3" aria-hidden="true" />
              {failedCount} failed
            </button>
          ) : null,
          approvalCount > 0 && onToggleApprovals ? (
            <button
              key="approvals"
              type="button"
              aria-pressed={approvalsOpen}
              onClick={onToggleApprovals}
              title="Pending approvals assigned to you in the watched and selected projects — click to show or hide them"
              className={`${PILL_BASE} bg-warning/10 text-warning ${approvalsOpen ? "ring-2 ring-amber-500" : ""}`}
            >
              {approvalCount} {approvalCount === 1 ? "approval" : "approvals"}
            </button>
          ) : null,
        ]}
        helpSection="pipelines"
      />
    </>
  );
}
