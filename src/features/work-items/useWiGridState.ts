import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { commandErrorMessage, snoozeItems, type WorkItemSummary } from '@/lib/azdoCommands';
import { pushToast } from '@/lib/toast';
import { useActiveWorkItemSnoozes } from './useActiveWorkItemSnoozes';
import { useGridColumns } from '@/lib/useGridColumns';
import { moveColumnBy, showColumn } from '@/lib/useColumnVisibility';
import { moveColumnTo } from '@/lib/columnDrag';
import type { CustomPreviewField } from './previewFieldsStorage';
import { loadCustomPreviewFields } from './previewFieldsStorage';
import { invalidateWorkItemSnoozeCaches } from './queryKeys';
import {
  DEFAULT_WI_COLUMN_WIDTHS,
  WI_COLUMN_MIN_WIDTHS,
  WI_COLUMN_MAX_WIDTHS,
  WI_COLUMN_WIDTHS_STORAGE_KEY,
  WI_VISIBLE_COLUMNS_STORAGE_KEY,
  WI_SORT_STORAGE_KEY,
  WI_COLUMN_FILTERS_STORAGE_KEY,
  WI_GRID_KEYS,
  WI_GRID_REQUIRED_COLUMNS,
  loadVisibleWorkItemColumns,
  defaultWorkItemSort,
  loadWorkItemSort,
  loadWorkItemColumnFilters,
  storeWorkItemColumnFilters,
  type WiSortKey,
  type WiSortColumn,
  type WiSortState,
  type FilterableColumn,
} from './workItemsGridHelpers';

export function useWiGridState({
  storageKeyScope,
  initialSort,
  extraColumns,
  onSortChange,
  snoozeOrganizationId,
  ownItems = false,
}: {
  storageKeyScope?: string;
  initialSort?: WiSortState;
  extraColumns: string[];
  onSortChange?: (sort: WiSortState) => void;
  snoozeOrganizationId?: string;
  /** Nearly every row is the user's own, so a narrow pane drops the assignee for the title. */
  ownItems?: boolean;
}) {
  const columnWidthsStorageKey = storageKeyScope
    ? `${WI_COLUMN_WIDTHS_STORAGE_KEY}:${storageKeyScope}`
    : WI_COLUMN_WIDTHS_STORAGE_KEY;
  const visibleColumnsStorageKey = storageKeyScope
    ? `${WI_VISIBLE_COLUMNS_STORAGE_KEY}:${storageKeyScope}`
    : WI_VISIBLE_COLUMNS_STORAGE_KEY;
  const sortStorageKey = storageKeyScope
    ? `${WI_SORT_STORAGE_KEY}:${storageKeyScope}`
    : WI_SORT_STORAGE_KEY;
  const columnFiltersStorageKey = storageKeyScope
    ? `${WI_COLUMN_FILTERS_STORAGE_KEY}:${storageKeyScope}`
    : WI_COLUMN_FILTERS_STORAGE_KEY;
  const [sort, setWiSort] = useState<WiSortState>(
    initialSort ?? loadWorkItemSort(sortStorageKey, defaultWorkItemSort()),
  );
  const [visibleColumns, setVisibleColumns] = useState<WiSortKey[]>(() =>
    loadVisibleWorkItemColumns(visibleColumnsStorageKey),
  );
  const [columnFilters, setColumnFilters] = useState<Partial<Record<FilterableColumn, Set<string>>>>(
    () => loadWorkItemColumnFilters(columnFiltersStorageKey),
  );
  const hideAssignee = ownItems && !columnFilters.assignedTo;
  const {
    template: wiColTemplate,
    minWidth: gridMinWidth,
    autoWidths: autoColumnWidths,
    resetWidths: resetColumnWidths,
    gridRef,
    shownColumns,
    resizeProps: columnResizeProps,
  } = useGridColumns({
    keys: WI_GRID_KEYS,
    visibleColumns,
    flexibleKey: "title",
    autoHide: ["tags", "projectName", ...(hideAssignee ? (["assignedTo"] as const) : []), "changedDate"],
    flexibleRoom: ownItems ? 280 : undefined,
    keepWidth: ["id"],
    defaults: DEFAULT_WI_COLUMN_WIDTHS,
    min: WI_COLUMN_MIN_WIDTHS,
    max: WI_COLUMN_MAX_WIDTHS,
    storageKey: columnWidthsStorageKey,
    prefixColumns: ["28px"],
    suffixColumns: extraColumns.map(() => "120px"),
  });
  const [copyToast, setCopyToast] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [lastCheckedIndex, setLastCheckedIndex] = useState<number | null>(null);
  const [columnMenuRect, setColumnMenuRect] = useState<DOMRect | null>(null);
  const [focusCommentRequest, setFocusCommentRequest] = useState(0);
  // Bumped by R on the grid: activates the Result panel and enters comment mode.
  const [resultCommentRequest, setResultCommentRequest] = useState(0);
  const [openAssigneeRequest, setOpenAssigneeRequest] = useState(0);
  const [openStateRequest, setOpenStateRequest] = useState(0);
  const [openPriorityRequest, setOpenPriorityRequest] = useState(0);
  const [openFieldRequest, setOpenFieldRequest] = useState(0);
  const [itemOverrides, setItemOverrides] = useState<Map<string, Partial<WorkItemSummary>>>(new Map());
  const [customPreviewFields, setCustomPreviewFields] = useState<CustomPreviewField[]>(
    () => loadCustomPreviewFields(),
  );
  const [openFilterCol, setOpenFilterCol] = useState<FilterableColumn | null>(null);
  const [filterAnchorRect, setFilterAnchorRect] = useState<DOMRect | null>(null);
  // The filter button that opened the dropdown, so focus can return to it on
  // close instead of being stranded on <body>.
  const filterButtonRef = useRef<HTMLElement | null>(null);
  const [staleOnly, setStaleOnly] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  // The grid now mounts through dockview's own React portal (one extra,
  // deferred commit beyond the panel's first render), so the scroller div's
  // ref attaches on a *later* commit than this hook's own mount effect --
  // a plain ref object gives no signal when that happens. `scrollerAttached`
  // is bumped by `setGridScrollNode` below whenever the ref (re)attaches, so
  // the viewport-measuring effect (which needs to depend on *something* that
  // changes at that moment) can pick a real, non-zero height instead of being
  // permanently stuck at its initial 0.
  const [scrollerAttached, setScrollerAttached] = useState<HTMLDivElement | null>(null);
  const setGridScrollNode = useCallback((node: HTMLDivElement | null) => {
    gridScrollRef.current = node;
    setScrollerAttached(node);
  }, []);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const previousResultKeysRef = useRef<string | null>(null);
  const queryClient = useQueryClient();
  const [showDone, setShowDone] = useState(false);
  const [triageVersion, setTriageVersion] = useState(0);
  const snoozeEnabled = !!snoozeOrganizationId;
  const [showSnoozed, setShowSnoozed] = useState(false);
  const [snoozeAnchorRect, setSnoozeAnchorRect] = useState<DOMRect | null>(null);
  const snoozeTargetRef = useRef<WorkItemSummary[]>([]);
  const snoozedKeys = useActiveWorkItemSnoozes(snoozeOrganizationId);
  const snoozeMutation = useMutation({
    mutationFn: snoozeItems,
    onSuccess: () => {
      if (snoozeOrganizationId) invalidateWorkItemSnoozeCaches(queryClient, snoozeOrganizationId);
      void queryClient.invalidateQueries({
        queryKey: ["snoozedItems", "work_item"],
      });
    },
    onError: (error) => pushToast(`Could not snooze: ${commandErrorMessage(error)}`),
  });

  // ─── Storage sync effects (1-6) ───────────────────────────────────────────

  useEffect(() => {
    setWiSort(initialSort ?? loadWorkItemSort(sortStorageKey, defaultWorkItemSort()));
  }, [initialSort?.direction, initialSort?.key, sortStorageKey]);

  useEffect(() => {
    setVisibleColumns(loadVisibleWorkItemColumns(visibleColumnsStorageKey));
    setColumnFilters(loadWorkItemColumnFilters(columnFiltersStorageKey));
  }, [columnFiltersStorageKey, visibleColumnsStorageKey]);

  useEffect(() => {
    localStorage.setItem(visibleColumnsStorageKey, JSON.stringify(visibleColumns));
  }, [visibleColumns, visibleColumnsStorageKey]);

  useEffect(() => {
    if (!initialSort) {
      localStorage.setItem(sortStorageKey, JSON.stringify(sort));
    }
  }, [initialSort, sort, sortStorageKey]);

  useEffect(() => {
    storeWorkItemColumnFilters(columnFiltersStorageKey, columnFilters);
  }, [columnFilters, columnFiltersStorageKey]);

  // ─── Column visibility handlers ───────────────────────────────────────────

  function applyWiSort(column: WiSortColumn) {
    setWiSort((current) => {
      const next: WiSortState =
        current.key !== column
          ? { key: column, direction: column === "changedDate" ? "desc" : "asc" }
          : { key: column, direction: current.direction === "asc" ? "desc" : "asc" };
      onSortChange?.(next);
      return next;
    });
  }

  function toggleColumnVisibility(column: WiSortKey) {
    if (WI_GRID_REQUIRED_COLUMNS.includes(column)) return;
    setVisibleColumns((current) =>
      current.includes(column)
        ? current.filter((value) => value !== column)
        : showColumn(WI_GRID_KEYS, current, column),
    );
  }

  function moveColumn(column: WiSortKey, delta: number) {
    setVisibleColumns((current) => moveColumnBy(current, column, delta));
  }

  function reorderColumn(from: WiSortKey, to: WiSortKey) {
    setVisibleColumns((current) => moveColumnTo(current, from, to));
  }

  function resetColumnVisibility() {
    setVisibleColumns([...WI_GRID_KEYS]);
    resetColumnWidths();
  }

  return {
    sort, setWiSort, applyWiSort,
    visibleColumns, setVisibleColumns, shownColumns,
    toggleColumnVisibility, moveColumn, reorderColumn, resetColumnVisibility,
    wiColTemplate, gridMinWidth, autoColumnWidths, resetColumnWidths, gridRef, columnResizeProps,
    copyToast, setCopyToast,
    checkedIds, setCheckedIds,
    lastCheckedIndex, setLastCheckedIndex,
    columnMenuRect, setColumnMenuRect,
    focusCommentRequest, setFocusCommentRequest,
    resultCommentRequest, setResultCommentRequest,
    openAssigneeRequest, setOpenAssigneeRequest,
    openStateRequest, setOpenStateRequest,
    openPriorityRequest, setOpenPriorityRequest,
    openFieldRequest, setOpenFieldRequest,
    itemOverrides, setItemOverrides,
    customPreviewFields, setCustomPreviewFields,
    columnFilters, setColumnFilters,
    openFilterCol, setOpenFilterCol,
    filterAnchorRect, setFilterAnchorRect,
    filterButtonRef,
    staleOnly, setStaleOnly,
    containerRef, gridScrollRef, setGridScrollNode, scrollerAttached, rowRefs, previousResultKeysRef,
    queryClient,
    showDone, setShowDone,
    triageVersion, setTriageVersion,
    snoozeEnabled, showSnoozed, setShowSnoozed, snoozedKeys,
    snoozeAnchorRect, setSnoozeAnchorRect,
    snoozeTargetRef, snoozeMutation,
  };
}

export type WiGridState = ReturnType<typeof useWiGridState>;
