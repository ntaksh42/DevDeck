import { forwardRef, useEffect, useState } from 'react';
import { AlertTriangle, Star } from 'lucide-react';
import { useIsFollowedWorkItem } from './FollowedWorkItemsContext';
import { LinkedPullRequestBadge } from './LinkedPullRequestBadge';
import type { WorkItemSummary } from '@/lib/azdoCommands';
import { focusPrimaryPreview } from '@/lib/utils';
import {
  loadRowColorRules,
  ROW_COLOR_RULES_CHANGED_EVENT,
  type RowColorRule,
} from '@/lib/rowColorRules';
import { openExternalUrl } from '@/lib/openExternal';
import { workItemStaleDays } from './workItemStale';
import {
  workItemCellValue,
  extraFieldValue,
  type WiSortKey,
  type WiSortColumn,
} from './workItemsGridHelpers';
import { gridRowStateClass } from '@/lib/gridRowState';
import { AgentNotesBadge } from '@/components/agent-notes/AgentNotesBadge';
import { AgentResultMark } from '@/components/agent-notes/AgentResultMark';

// Reactively reads the row color rules and refreshes when they change in
// Settings or another tab (mirrors useKeybindings in App.tsx).
export function useRowColorRules(): RowColorRule[] {
  const [rules, setRules] = useState<RowColorRule[]>(loadRowColorRules);
  useEffect(() => {
    const refresh = () => setRules(loadRowColorRules());
    window.addEventListener(ROW_COLOR_RULES_CHANGED_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(ROW_COLOR_RULES_CHANGED_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  return rules;
}

export const WorkItemGridRow = forwardRef<
  HTMLDivElement,
  {
    item: WorkItemSummary;
    selected: boolean;
    checked: boolean;
    unread: boolean;
    columnTemplate: string;
    sortKey?: WiSortColumn;
    visibleColumns: WiSortKey[];
    extraColumns: string[];
    staleThresholdDays: number;
    rowColorClass: string | null;
    onSelect: (modifiers: { shiftKey: boolean; ctrlKey: boolean }) => void;
    onCheckedChange: (checked: boolean, shiftKey: boolean) => void;
  }
>(({ item, selected, checked, unread, columnTemplate, sortKey, visibleColumns, extraColumns, staleThresholdDays, rowColorClass, onSelect, onCheckedChange }, ref) => {
  const staleDays = workItemStaleDays(item, Date.now());
  const isStale = staleDays !== null && staleDays >= staleThresholdDays;
  const isFollowed = useIsFollowedWorkItem(item.organizationId, item.id);
  return (
  <div
    ref={ref}
    tabIndex={selected ? 0 : -1}
    role="row"
    aria-selected={selected || checked}
    onClick={(e) => onSelect({ shiftKey: e.shiftKey, ctrlKey: e.ctrlKey || e.metaKey })}
    onKeyDown={(e) => {
      if ((e.target as HTMLElement).closest("button,input")) return;
      if (e.key === "Enter") {
        e.stopPropagation();
        if (e.ctrlKey && item.webUrl) openExternalUrl(item.webUrl);
        else focusPrimaryPreview();
      } else if ((e.key === "o" || e.key === "O") && item.webUrl) {
        e.stopPropagation();
        openExternalUrl(item.webUrl);
      }
    }}
    className={`grid h-[29px] cursor-pointer select-none items-center gap-2 overflow-hidden border-b border-border px-2 text-sm outline-none focus:ring-2 focus:ring-inset focus:ring-ring ${gridRowStateClass({
      selected,
      inMultiSelection: checked,
      isStale,
      customClass: rowColorClass,
    })}`}
    style={{ gridTemplateColumns: columnTemplate }}
  >
    <div className="flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
      <input
        type="checkbox"
        checked={checked}
        aria-label={`Select #${item.id}`}
        // Rows select with Shift+↑ ↓; keep the grid a single tab stop.
        tabIndex={-1}
        onChange={() => {}}
        onClick={(e) => {
          e.stopPropagation();
          onCheckedChange(e.currentTarget.checked, e.shiftKey);
        }}
        className="h-3.5 w-3.5 cursor-pointer rounded border-input"
      />
    </div>
    {visibleColumns.map((column) => {
      const isTitle = column === "title";
      return (
        <div
          key={column}
          data-sorted={sortKey === column || undefined}
          className={`flex h-full min-w-0 items-center gap-1 data-[sorted]:bg-primary/[0.07] ${isTitle ? "relative" : "[&>*]:min-w-0"}`}
          style={
            isTitle && item.depth
              ? { paddingLeft: Math.min(item.depth, 8) * 14 }
              : undefined
          }
        >
          {isTitle && !!item.depth && (
            <span aria-hidden="true" className="absolute top-0 h-1/2 w-2 border-b border-l border-muted-foreground/60"
              style={{ left: Math.min(item.depth, 8) * 14 - 11 }} />
          )}
          {isTitle ? <AgentResultMark target="work-item" itemId={item.id} /> : null}
          {isTitle && unread ? (
            <span
              role="img"
              aria-label="Unread activity"
              title="Changed since you last opened it"
              className="h-2 w-2 shrink-0 rounded-full bg-blue-500"
            />
          ) : null}
          {isTitle ? (
            <span className="min-w-0 flex-1 truncate">
              {workItemCellValue(item, column)}
            </span>
          ) : (
            <div className="truncate">{workItemCellValue(item, column)}</div>
          )}
          {isTitle ? (
            <span className="ml-auto flex shrink-0 items-center gap-1.5">
              {isFollowed ? (
                <Star
                  role="img"
                  className="h-3.5 w-3.5 shrink-0 fill-current text-yellow-500"
                  aria-label="Following"
                >
                  <title>Following</title>
                </Star>
              ) : null}
              {isStale ? (
                <AlertTriangle
                  role="img"
                  className="h-3.5 w-3.5 shrink-0 text-orange-600 dark:text-orange-400"
                  aria-label={`Not updated for ${staleDays} days`}
                >
                  <title>Not updated for {staleDays} days</title>
                </AlertTriangle>
              ) : null}
              <LinkedPullRequestBadge item={item} />
              <AgentNotesBadge target="work-item" itemId={item.id} />
            </span>
          ) : null}
        </div>
      );
    })}
    {extraColumns.map((referenceName) => {
      const value = extraFieldValue(item, referenceName);
      return (
        <div key={referenceName} data-sorted={sortKey === `field:${referenceName}` || undefined} className="flex h-full min-w-0 items-center data-[sorted]:bg-primary/[0.07]">
          <span className="truncate text-xs text-muted-foreground" title={value ?? undefined}>
            {value ?? "—"}
          </span>
        </div>
      );
    })}
  </div>
  );
});
WorkItemGridRow.displayName = "WorkItemGridRow";
