import { memo, useCallback, useMemo, useRef, type ReactNode } from 'react';
import { LoadingState, PreviewEmptyState, SEARCH_EMPTY_HINT } from '@/components/StateDisplay';
import type { WorkItemSummary } from '@/lib/azdoCommands';
import { matchRowColorClass, type RowColorRule } from '@/lib/rowColorRules';
import { focusPrimaryGrid } from '@/lib/utils';
import { workItemUnreadKey } from './workItemUnreadTracking';
import { WorkItemGridRow } from './WorkItemGridRow';
import { useVirtualRowWindow } from '@/lib/useGridVirtualizer';
import { useHoldRows } from '@/lib/useHoldRows';
import {
  WI_GRID_OVERSCAN,
  WI_GRID_ROW_HEIGHT,
  workItemSummaryKey,
  type WiSortKey,
  type WiSortColumn,
  type WiSortState,
} from './workItemsGridHelpers';

export function WiGridBody({
  list,
  scroller,
  showBlockingLoading,
  searched,
  sorted,
  displayed,
  emptyMessage,
  emptyContent,
  clearAllFilters,
  selectedIndex,
  checkedIds,
  unreadKeys,
  wiColTemplate,
  sort,
  visibleColumns,
  extraColumns,
  staleThresholdDays,
  rowColorRules,
  rowRefs,
  setSelectedIndex,
  handleCheckboxChange,
  onShiftRangeSelect,
  onCtrlToggleSelect,
  onClearSelection,
}: {
  list: string;
  /** The scroll container: its viewport picks the rows to render. */
  scroller: HTMLDivElement | null;
  showBlockingLoading: boolean;
  searched: boolean;
  sorted: WorkItemSummary[];
  displayed: WorkItemSummary[];
  emptyMessage: string | undefined;
  /** Replaces the default "Run a search" empty state (e.g. recent searches). */
  emptyContent?: ReactNode;
  clearAllFilters: () => void;
  selectedIndex: number;
  checkedIds: Set<string>;
  unreadKeys: Set<string>;
  wiColTemplate: string;
  sort: WiSortState;
  visibleColumns: WiSortKey[];
  extraColumns: string[];
  staleThresholdDays: number;
  rowColorRules: RowColorRule[];
  rowRefs: React.RefObject<(HTMLDivElement | null)[]>;
  setSelectedIndex: (i: number) => void;
  handleCheckboxChange: (index: number, checked: boolean, shiftKey: boolean) => void;
  onShiftRangeSelect: (index: number, anchorIndex?: number) => void;
  onCtrlToggleSelect: (index: number, focusedIndex: number) => void;
  onClearSelection: () => void;
}) {
  // The scroll position is tracked here, so scrolling re-renders only the rows
  // and not the grid's header, status bar, or preview.
  const {
    width: paneWidth,
    firstRow: firstVirtualRow,
    lastRow,
    topPadding: virtualTopPadding,
    bottomPadding: virtualBottomPadding,
    totalHeight,
  } = useVirtualRowWindow(scroller, {
    rowCount: displayed.length,
    rowHeight: WI_GRID_ROW_HEIGHT,
    overscan: WI_GRID_OVERSCAN,
  });
  useHoldRows(scroller, {
    list, rows: displayed, keyOf: workItemSummaryKey, rowHeight: WI_GRID_ROW_HEIGHT, viewKey: `${sort.key}:${sort.direction}`,
  });
  const virtualRows = displayed.slice(firstVirtualRow, lastRow);

  // Rows read the focused index from this ref rather than as a prop: passing
  // `selectedIndex` to every row would invalidate the whole memoized window on
  // each arrow-key press, which is exactly what the memo is there to avoid.
  const focusedIndexRef = useRef(selectedIndex);
  focusedIndexRef.current = selectedIndex;
  // Same reason: checking the first row must not re-render every other one.
  const hasCheckedRowsRef = useRef(false);
  hasCheckedRowsRef.current = checkedIds.size > 0;

  const inPane = (node: ReactNode) => (
    <div className="sticky left-0 flex flex-col" style={{ width: paneWidth || undefined }}>
      {node}
    </div>
  );
  if (showBlockingLoading) {
    return inPane(<LoadingState />);
  }
  if (!searched) {
    return inPane(
      emptyContent ?? (
        <PreviewEmptyState
          message={emptyMessage ?? "Run a search to load work items."}
          hint={emptyMessage ? undefined : SEARCH_EMPTY_HINT}
        />
      ),
    );
  }
  if (sorted.length === 0) {
    return inPane(
      <div className="flex min-h-24 items-center justify-center text-sm text-muted-foreground">
        No work items matched.
      </div>,
    );
  }
  if (displayed.length === 0) {
    return inPane(
      <div className="flex min-h-24 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
        <span>No items match the active filters.</span>
        <button
          type="button"
          onClick={() => {
            clearAllFilters();
            // The button unmounts with the empty state.
            window.setTimeout(focusPrimaryGrid, 0);
          }}
          className="rounded border border-border px-2 py-0.5 text-xs hover:bg-secondary"
        >
          Clear filters
        </button>
      </div>,
    );
  }
  return (
    <div
      role="grid"
      aria-label="Work items"
      data-primary-grid="true"
      tabIndex={-1}
      style={{ minHeight: totalHeight }}
    >
      {virtualTopPadding > 0 ? (
        <div style={{ height: virtualTopPadding }} />
      ) : null}
      {virtualRows.map((item, offset) => (
        <MemoWiRow
          key={`${item.organizationId}:${item.projectId}:${item.id}`}
          index={firstVirtualRow + offset}
          item={item}
          selected={firstVirtualRow + offset === selectedIndex}
          checked={checkedIds.has(workItemSummaryKey(item))}
          unread={unreadKeys.has(workItemUnreadKey(item.organizationId, item.id))}
          columnTemplate={wiColTemplate}
          sortKey={sort.key}
          visibleColumns={visibleColumns}
          extraColumns={extraColumns}
          staleThresholdDays={staleThresholdDays}
          rowColorRules={rowColorRules}
          rowRefs={rowRefs}
          hasCheckedRowsRef={hasCheckedRowsRef}
          focusedIndexRef={focusedIndexRef}
          setSelectedIndex={setSelectedIndex}
          handleCheckboxChange={handleCheckboxChange}
          onShiftRangeSelect={onShiftRangeSelect}
          onCtrlToggleSelect={onCtrlToggleSelect}
          onClearSelection={onClearSelection}
        />
      ))}
      {virtualBottomPadding > 0 ? (
        <div style={{ height: virtualBottomPadding }} />
      ) : null}
    </div>
  );
}

// One virtualized row. Memoized so that moving the selection, typing in the
// filter box, or a background sync only re-renders the rows whose own props
// changed instead of every visible row. The click handlers are built here (not
// in the parent's map) so they stay stable per row, and the pre-click focused
// index is read from a ref for the same reason.
const MemoWiRow = memo(function MemoWiRow({
  index,
  item,
  selected,
  checked,
  unread,
  columnTemplate,
  sortKey,
  visibleColumns,
  extraColumns,
  staleThresholdDays,
  rowColorRules,
  rowRefs,
  hasCheckedRowsRef,
  focusedIndexRef,
  setSelectedIndex,
  handleCheckboxChange,
  onShiftRangeSelect,
  onCtrlToggleSelect,
  onClearSelection,
}: {
  index: number;
  item: WorkItemSummary;
  selected: boolean;
  checked: boolean;
  unread: boolean;
  columnTemplate: string;
  sortKey: WiSortColumn;
  visibleColumns: WiSortKey[];
  extraColumns: string[];
  staleThresholdDays: number;
  rowColorRules: RowColorRule[];
  rowRefs: React.RefObject<(HTMLDivElement | null)[]>;
  hasCheckedRowsRef: React.RefObject<boolean>;
  focusedIndexRef: React.RefObject<number>;
  setSelectedIndex: (i: number) => void;
  handleCheckboxChange: (index: number, checked: boolean, shiftKey: boolean) => void;
  onShiftRangeSelect: (index: number, anchorIndex?: number) => void;
  onCtrlToggleSelect: (index: number, focusedIndex: number) => void;
  onClearSelection: () => void;
}) {
  const setRef = useCallback(
    (el: HTMLDivElement | null) => {
      rowRefs.current[index] = el;
    },
    [rowRefs, index],
  );

  const onSelect = useCallback(
    ({ shiftKey, ctrlKey }: { shiftKey: boolean; ctrlKey: boolean }) => {
      // Shift/Ctrl+click drives the same checkbox selection the bulk actions
      // and Ctrl+C already read from, so the row body and the checkbox never
      // disagree about what is selected.
      const focusedIndex = focusedIndexRef.current;
      if (shiftKey) {
        // Anchor the range on the row that was focused *before* this click, so
        // the first Shift+click still selects a range.
        onShiftRangeSelect(index, focusedIndex);
      } else if (ctrlKey) {
        // Seed from the focused row so the first Ctrl+click grows the selection
        // to two rows rather than leaving just the clicked one.
        onCtrlToggleSelect(index, focusedIndex);
      } else if (hasCheckedRowsRef.current) {
        // A plain click on the row body starts a fresh selection, the same as
        // the other grids. The checkbox column is untouched, so deliberate
        // checkbox picking still survives a click elsewhere.
        onClearSelection();
      }
      setSelectedIndex(index);
    },
    [
      index,
      hasCheckedRowsRef,
      focusedIndexRef,
      onShiftRangeSelect,
      onCtrlToggleSelect,
      onClearSelection,
      setSelectedIndex,
    ],
  );

  const onCheckedChange = useCallback(
    (nextChecked: boolean, shiftKey: boolean) => handleCheckboxChange(index, nextChecked, shiftKey),
    [handleCheckboxChange, index],
  );

  const rowColorClass = useMemo(
    () =>
      matchRowColorClass(
        {
          state: item.state,
          type: item.workItemType,
          assignedTo: item.assignedTo,
          title: item.title,
        },
        rowColorRules,
      ),
    [item.state, item.workItemType, item.assignedTo, item.title, rowColorRules],
  );

  return (
    <WorkItemGridRow
      ref={setRef}
      item={item}
      selected={selected}
      checked={checked}
      unread={unread}
      columnTemplate={columnTemplate}
      sortKey={sortKey}
      visibleColumns={visibleColumns}
      extraColumns={extraColumns}
      staleThresholdDays={staleThresholdDays}
      rowColorClass={rowColorClass}
      onSelect={onSelect}
      onCheckedChange={onCheckedChange}
    />
  );
});

// Re-export the key helper so WiGridBody callers can use it without a separate import.
export { workItemSummaryKey };
