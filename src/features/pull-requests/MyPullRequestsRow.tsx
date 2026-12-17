import { type ReactNode, Fragment, forwardRef } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, CircleDashed, Loader, XCircle } from "lucide-react";
import { type MyCreatedPullRequestSummary } from "@/lib/azdoCommands";
import { AgentNotesBadge } from "@/components/agent-notes/AgentNotesBadge";
import { AgentResultMark } from "@/components/agent-notes/AgentResultMark";
import type { ColumnDragProps } from "@/lib/columnDrag";
import { formatDate, formatRelativeDate } from "@/lib/utils";
import { openExternalUrl } from "@/lib/openExternal";
import { sortLabels, type SortKey, type SortState } from "./myPullRequestsTypes";
import { gridRowStateClass } from "@/lib/gridRowState";

export function renderCell(key: SortKey, pr: MyCreatedPullRequestSummary): ReactNode {
  switch (key) {
    case "pullRequestId":
      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (pr.webUrl) openExternalUrl(pr.webUrl);
          }}
          className="truncate text-left font-mono text-xs text-link hover:underline"
          title={`PR #${pr.pullRequestId} (Ctrl+Enter)`}
          tabIndex={-1}
        >
          #{pr.pullRequestId}
        </button>
      );
    case "repositoryName":
      return (
        <span className="truncate text-sm text-foreground" title={pr.repositoryName}>
          {pr.repositoryName}
        </span>
      );
    case "title":
      return (
        <div className="flex min-w-0 items-center gap-1.5">
          <AgentResultMark target="pull-request" itemId={pr.pullRequestId} />
          {pr.ciStatus === "failed" ? (
            <span title={`CI failed${pr.ciContext ? `: ${pr.ciContext}` : ""}`} className="inline-flex shrink-0 text-destructive">
              <XCircle className="h-3.5 w-3.5" aria-label="CI failed" />
            </span>
          ) : pr.ciStatus === "succeeded" ? (
            <span title={`CI passed${pr.ciContext ? `: ${pr.ciContext}` : ""}`} className="inline-flex shrink-0 text-success">
              <CheckCircle2 className="h-3.5 w-3.5" aria-label="CI passed" />
            </span>
          ) : pr.ciStatus === "in_progress" ? (
            <span title="CI running" className="inline-flex shrink-0 text-warning">
              <Loader className="h-3.5 w-3.5 animate-spin" aria-label="CI running" />
            </span>
          ) : pr.ciStatus ? (
            <span title="CI not run" className="inline-flex shrink-0 text-muted-foreground">
              <CircleDashed className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          ) : null}
          <span className="truncate font-medium text-foreground" title={pr.title}>
            {pr.title}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-1">
            {pr.readyToMerge && !pr.isDraft && (
              <span className="rounded border border-success/30 bg-success/10 px-1.5 py-0.5 text-2xs font-medium text-success">
                Ready to merge
              </span>
            )}
            {pr.isDraft && (
              <span className="inline-flex items-center rounded border border-input bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground">
                Draft
              </span>
            )}
            {pr.mergeStatus === "conflicts" ? (
              <span
                className="inline-flex items-center rounded border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 text-2xs font-medium text-destructive"
                title="This pull request has merge conflicts"
              >
                Conflicts
              </span>
            ) : null}
            <AgentNotesBadge target="pull-request" itemId={pr.pullRequestId} />
          </span>
        </div>
      );
    case "creationDate":
      return (
        <span className="text-xs text-muted-foreground" title={formatDate(pr.creationDate)}>
          {formatRelativeDate(pr.creationDate)}
        </span>
      );
    case "targetRefName":
      return (
        <span className="truncate text-xs text-muted-foreground" title={pr.targetRefName}>
          {pr.targetRefName}
        </span>
      );
    case "approvals": {
      const complete = pr.reviewerCount > 0 && pr.approvals >= pr.reviewerCount;
      return (
        <span
          className="inline-flex items-center gap-1 text-xs tabular-nums text-muted-foreground"
          title={`${pr.approvals} of ${pr.reviewerCount} reviewers approved`}
        >
          <CheckCircle2
            className={`h-3.5 w-3.5 ${complete ? "text-success" : "text-muted-foreground"}`}
            aria-hidden="true"
          />
          {pr.approvals}/{pr.reviewerCount}
        </span>
      );
    }
  }
}

export function SortHeaderButton({
  column,
  sort,
  onSort,
  resizeHandle,
  dragProps,
}: {
  column: SortKey;
  sort: SortState;
  onSort: (column: SortKey) => void;
  resizeHandle?: ReactNode;
  dragProps?: ColumnDragProps;
}) {
  const active = sort.key === column;
  const label = sortLabels[column];
  return (
    <div
      role="columnheader"
      aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}
      className="relative min-w-0 data-[drop-target=true]:bg-primary/15 data-[drop-target=true]:ring-1 data-[drop-target=true]:ring-primary"
      {...dragProps?.cell}
    >
      <div className="flex min-w-0 items-center">
        <button
          type="button"
          aria-label={`Sort by ${label}`}
          onClick={() => onSort(column)}
          {...dragProps?.handle}
          className={`flex min-w-0 flex-1 items-center gap-1 rounded px-1 py-0.5 text-left hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-ring ${
            active ? "text-foreground" : ""
          }`}
        >
          <span className="truncate">{label}</span>
          {active ? (
            sort.direction === "asc" ? (
              <ChevronUp className="h-3 w-3 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
            )
          ) : (
            <span className="h-3 w-3 shrink-0" aria-hidden="true" />
          )}
        </button>
      </div>
      {resizeHandle}
    </div>
  );
}

export const CreatedPrRow = forwardRef<
  HTMLDivElement,
  {
    pr: MyCreatedPullRequestSummary;
    selected: boolean;
    inMultiSelection: boolean;
    columnTemplate: string;
    visibleColumns: SortKey[];
    onSelect: (modifiers: { shiftKey: boolean; ctrlKey: boolean }) => void;
  }
>(({ pr, selected, inMultiSelection, columnTemplate, visibleColumns, onSelect }, ref) => {
  return (
    <div
      ref={ref}
      tabIndex={selected ? 0 : -1}
      role="row"
      aria-selected={selected || inMultiSelection}
      onClick={(e) => onSelect({ shiftKey: e.shiftKey, ctrlKey: e.ctrlKey || e.metaKey })}
      className={`grid h-[29px] cursor-pointer select-none items-center whitespace-nowrap gap-2 border-b border-border px-2 text-sm outline-none focus:ring-2 focus:ring-inset focus:ring-ring ${gridRowStateClass({ selected, inMultiSelection })}`}
      style={{ gridTemplateColumns: columnTemplate }}
    >
      {visibleColumns.map((key) => (
        <Fragment key={key}>{renderCell(key, pr)}</Fragment>
      ))}
    </div>
  );
});
CreatedPrRow.displayName = "CreatedPrRow";
