import { type ReactNode, Fragment, forwardRef } from 'react';
import { type PullRequestSummary } from '@/lib/azdoCommands';
import { formatDate, formatRelativeDate } from '@/lib/utils';
import { formatPrNumber } from '@/lib/prNumber';
import { openExternalUrl } from '@/lib/openExternal';
import { focusPrimaryPreview } from '@/lib/utils';
import { AgentNotesBadge } from '@/components/agent-notes/AgentNotesBadge';
import { AgentResultMark } from '@/components/agent-notes/AgentResultMark';
import { PR_STATUS_COLORS, type PrSearchColumnKey } from './PrSearchTypes';
import { gridRowStateClass } from '@/lib/gridRowState';

// Cells stay direct grid items (keyed Fragment) so the column template lines up.
export function renderPrSearchCell(key: PrSearchColumnKey, pr: PullRequestSummary): ReactNode {
  switch (key) {
    case "pullRequestId":
      return (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); if (pr.webUrl) openExternalUrl(pr.webUrl); }}
          className="truncate text-left font-mono text-xs text-link hover:underline"
          title={`PR ${formatPrNumber(pr.pullRequestId)} (Ctrl+Enter)`}
          tabIndex={-1}
        >
          {formatPrNumber(pr.pullRequestId)}
        </button>
      );
    case "status": {
      const statusColor = PR_STATUS_COLORS[pr.status] ?? "bg-secondary text-foreground border-border";
      return (
        <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-xs font-medium capitalize ${statusColor}`}>
          {pr.status}
        </span>
      );
    }
    case "title":
      return (
        <div className="flex min-w-0 items-center gap-1.5">
          <AgentResultMark target="pull-request" itemId={pr.pullRequestId} />
          <span className="truncate font-medium text-foreground" title={pr.title}>
            {pr.title}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-1">
            {pr.isDraft ? (
              <span className="inline-flex items-center rounded border border-input bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground">
                Draft
              </span>
            ) : null}
            <AgentNotesBadge target="pull-request" itemId={pr.pullRequestId} />
          </span>
        </div>
      );
    case "repository":
      return (
        <span className="truncate text-xs text-muted-foreground" title={`${pr.projectName} / ${pr.repositoryName}`}>
          {pr.projectName} / {pr.repositoryName}
        </span>
      );
    case "author":
      return (
        <span className="truncate text-sm text-muted-foreground" title={pr.createdBy ?? "Unknown"}>
          {pr.createdBy ?? "Unknown"}
        </span>
      );
    case "date": {
      const dateValue = pr.status !== "active" && pr.closedDate ? pr.closedDate : pr.creationDate;
      const datePrefix = pr.status !== "active" && pr.closedDate ? "Closed " : "Created ";
      return (
        <span className="text-xs text-muted-foreground" title={`${datePrefix}${formatDate(dateValue)}`}>
          {formatRelativeDate(dateValue)}
        </span>
      );
    }
    case "branch":
      return (
        <span className="truncate text-xs text-muted-foreground" title={`${pr.sourceRefName} → ${pr.targetRefName}`}>
          {pr.sourceRefName} → {pr.targetRefName}
        </span>
      );
  }
}

export const PrSearchRow = forwardRef<
  HTMLDivElement,
  {
    pr: PullRequestSummary;
    selected: boolean;
    inMultiSelection: boolean;
    columnTemplate: string;
    visibleColumns: PrSearchColumnKey[];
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
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).closest("button")) return;
        if (e.key === "Enter") {
          e.stopPropagation();
          if (e.ctrlKey && pr.webUrl) openExternalUrl(pr.webUrl);
          else focusPrimaryPreview();
        }
      }}
      className={`grid h-[29px] cursor-pointer select-none items-center whitespace-nowrap gap-2 border-b border-border px-2 text-sm outline-none focus:ring-2 focus:ring-inset focus:ring-ring ${gridRowStateClass({ selected, inMultiSelection })}`}
      style={{ gridTemplateColumns: columnTemplate }}
    >
      {visibleColumns.map((key) => (
        <Fragment key={key}>{renderPrSearchCell(key, pr)}</Fragment>
      ))}
    </div>
  );
});
PrSearchRow.displayName = "PrSearchRow";
