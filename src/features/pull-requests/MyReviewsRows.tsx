import type { RefObject } from 'react';
import type { ReviewPullRequestSummary } from '@/lib/azdoCommands';
import { useVirtualRowWindow } from '@/lib/useGridVirtualizer';
import { useHoldRows } from '@/lib/useHoldRows';
import { MemoReviewPrRow } from './MemoReviewPrRow';
import { reviewTriageKey } from './myReviewsHelpers';
import { reviewRowKey } from './myReviewsGrouping';
import type { useReviewGroupReorder } from './useReviewGroupReorder';
import {
  PR_GRID_OVERSCAN,
  PR_GRID_ROW_HEIGHT,
  type GridSection,
  type ReviewGroupBy,
  type ReviewRow,
  type SortKey,
} from './myReviewsTypes';
import { ReviewSectionHeader } from './ReviewSectionHeader';

/** The virtualized PR rows. Scrolling re-renders this component only. */
export function MyReviewsRows({
  authored,
  list,
  scroller,
  rows,
  viewKey,
  groupBy,
  collapsedGroups,
  toggleSection,
  groupReorderProps,
  columnTemplate,
  selectedIndex,
  selectedKeys,
  returnedKeys,
  updatedKeys,
  shownColumns,
  staleThresholdDays,
  rowRefs,
  setSelectedIndex,
  extendSelectionToIndex,
  toggleSelectionAt,
  clearMultiSelection,
}: {
  authored: boolean;
  list: string;
  scroller: HTMLDivElement | null;
  rows: ReviewRow[];
  viewKey: string;
  groupBy: ReviewGroupBy;
  collapsedGroups: ReadonlySet<string>;
  toggleSection: (key: string) => void;
  groupReorderProps: ReturnType<typeof useReviewGroupReorder>['groupReorderProps'];
  columnTemplate: string;
  selectedIndex: number;
  selectedKeys: ReadonlySet<string>;
  returnedKeys: ReadonlySet<string>;
  updatedKeys: ReadonlySet<string>;
  shownColumns: SortKey[];
  staleThresholdDays: number;
  rowRefs: RefObject<(HTMLDivElement | null)[]>;
  setSelectedIndex: (index: number) => void;
  extendSelectionToIndex: (index: number, anchorKey?: string) => void;
  toggleSelectionAt: (index: number) => void;
  clearMultiSelection: () => void;
}) {
  const { firstRow, lastRow, topPadding, bottomPadding, totalHeight } = useVirtualRowWindow(scroller, {
    rowCount: rows.length,
    rowHeight: PR_GRID_ROW_HEIGHT,
    overscan: PR_GRID_OVERSCAN,
  });
  useHoldRows(scroller, {
    list,
    rows,
    keyOf: reviewRowKey,
    rowHeight: PR_GRID_ROW_HEIGHT,
    viewKey,
  });
  const virtualRows = rows.slice(firstRow, lastRow);

  return (
    <div
      role="grid"
      aria-label={authored ? 'My pull requests' : 'My review pull requests'}
      data-primary-grid="true"
      tabIndex={-1}
      style={{ minHeight: totalHeight }}
    >
      {topPadding > 0 ? <div style={{ height: topPadding }} /> : null}
      {virtualRows.map((row: ReviewRow) => {
        if (row.kind === 'header') {
          const collapsed = collapsedGroups.has(row.key);
          return (
            <ReviewSectionHeader
              key={`header:${row.key}`}
              label={row.label}
              count={row.count}
              collapsed={collapsed}
              preview={row.preview}
              section={groupBy === 'status' ? (row.key as GridSection) : undefined}
              onToggle={() => toggleSection(row.key)}
              {...groupReorderProps(row.key)}
            />
          );
        }
        const pr: ReviewPullRequestSummary = row.pr;
        const key = reviewTriageKey(pr);
        return (
          <MemoReviewPrRow
            key={`${pr.organizationId}-${pr.repositoryId}-${pr.pullRequestId}`}
            prIndex={row.prIndex}
            columnTemplate={columnTemplate}
            pr={pr}
            focused={row.prIndex === selectedIndex}
            selected={selectedKeys.size ? selectedKeys.has(key) : row.prIndex === selectedIndex}
            returned={returnedKeys.has(key)}
            updated={updatedKeys.has(key)}
            visibleColumns={shownColumns}
            staleThresholdDays={staleThresholdDays}
            rowRefs={rowRefs}
            setSelectedIndex={setSelectedIndex}
            extendSelectionToIndex={extendSelectionToIndex}
            toggleSelectionAt={toggleSelectionAt}
            clearMultiSelection={clearMultiSelection}
          />
        );
      })}
      {bottomPadding > 0 ? <div style={{ height: bottomPadding }} /> : null}
    </div>
  );
}
