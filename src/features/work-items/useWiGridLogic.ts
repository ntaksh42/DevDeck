import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parkGridFocus } from '@/lib/parkGridFocus';
import { scrollGridRowIntoView } from '@/lib/useGridVirtualizer';
import { useQuery } from '@tanstack/react-query';
import {
  getWorkItemPreview,
  getAppSettings,
  DEFAULT_WORK_ITEM_STALE_THRESHOLD_DAYS,
  type WorkItemPreview,
  type WorkItemSummary,
} from '@/lib/azdoCommands';
import { recordRecentWorkItem } from '@/lib/recentItems';
import { isTauriRuntime } from '@/lib/runtime';
import { whenSettled } from '@/lib/settledFetch';
import { useKeyedGridSelection } from '@/lib/useKeyedGridSelection';
import { useGridFocusRestoration } from '@/lib/useGridFocusRestoration';
import { hasBlockingViewSwitchOverlay } from './workItemViewsShortcuts';
import { markWorkItemRead, reconcileUnread, seedDemoUnread, workItemUnreadKey } from './workItemUnreadTracking';
import { activeArchivedKeys } from '@/lib/triage';
import { isWorkItemStale } from './workItemStale';
import {
  WI_GRID_ROW_HEIGHT,
  FILTERABLE_COLUMNS,
  compareWorkItems,
  activeColumnFilterCount,
  workItemSummaryKey,
  workItemTriageSnapshot,
  type FilterableColumn,
} from './workItemsGridHelpers';
import { useRowColorRules } from './WorkItemGridRow';
import { useBulkActions } from './useBulkActions';
import { workItemQueryKeys } from './queryKeys';
import { loadWorkItemPreview } from './loadWorkItemPreview';
import { createWiKeyHandler } from './wiGridKeyHandler';
import { useWiRowSelection } from './wiRowSelection';
import type { WiGridState } from './useWiGridState';

export interface WiGridLogicProps {
  results: WorkItemSummary[];
  loading: boolean;
  /** Names the list among all lists of the app. */
  list: string;
  triageScope?: string;
  extraColumns: string[];
  extraColumnLabel?: (referenceName: string) => string;
  activeExternalFilterCount?: number;
  onClearExternalFilters?: () => void;
  autoFocus: boolean;
}

export function useWiGridLogic(
  props: WiGridLogicProps,
  state: WiGridState,
) {
  const {
    results, triageScope, extraColumns, extraColumnLabel, loading, activeExternalFilterCount = 0,
    onClearExternalFilters, autoFocus,
  } = props;
  const {
    sort, visibleColumns,
    checkedIds, setCheckedIds,
    lastCheckedIndex, setLastCheckedIndex,
    columnFilters, setColumnFilters,
    openFilterCol, setOpenFilterCol,
    setFilterAnchorRect, filterButtonRef,
    itemOverrides, setItemOverrides,
    setColumnMenuRect,
    setCopyToast,
    setFocusCommentRequest, setResultCommentRequest,
    setOpenAssigneeRequest, setOpenStateRequest, setOpenPriorityRequest, setOpenFieldRequest,
    setTriageVersion, triageVersion, showDone,
    containerRef, gridScrollRef, rowRefs, previousResultKeysRef,
    queryClient,
    snoozeEnabled, snoozeTargetRef, setSnoozeAnchorRect, snoozedKeys,
    customPreviewFields,
  } = state;

  // ─── Derived / computed state ─────────────────────────────────────────────

  const archivedKeys = useMemo(() => {
    if (!triageScope) return new Set<string>();
    const snapshots = new Map(
      results.map((item) => [workItemSummaryKey(item), workItemTriageSnapshot(item)]),
    );
    return activeArchivedKeys(triageScope, snapshots);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results, triageScope, triageVersion]);

  const effectiveResults = useMemo(
    () =>
      results
        .filter(
          (item) =>
            (!triageScope || archivedKeys.has(workItemSummaryKey(item)) === showDone) &&
            !snoozedKeys.has(String(item.id)),
        )
        .map((item) => {
          if (!itemOverrides.size) return item;
          const override = itemOverrides.get(workItemSummaryKey(item));
          return override ? { ...item, ...override } : item;
        }),
    [archivedKeys, itemOverrides, results, showDone, snoozedKeys, triageScope],
  );

  const sorted = useMemo(
    () =>
      effectiveResults.slice().sort((a, b) => {
        const result = compareWorkItems(a, b, sort.key);
        return sort.direction === "asc" ? result : -result;
      }),
    [effectiveResults, sort],
  );

  const columnUniqueValues = useMemo(() => {
    const map = {} as Record<FilterableColumn, string[]>;
    for (const col of Object.keys(FILTERABLE_COLUMNS) as FilterableColumn[]) {
      map[col] = [...new Set(effectiveResults.map(FILTERABLE_COLUMNS[col]))].sort();
    }
    return map;
  }, [effectiveResults]);

  const settingsQuery = useQuery({
    queryKey: ["appSettings"],
    queryFn: getAppSettings,
    staleTime: 5 * 60_000,
  });
  const staleThresholdDays =
    settingsQuery.data?.workItemStaleThresholdDays ??
    DEFAULT_WORK_ITEM_STALE_THRESHOLD_DAYS;
  const rowColorRules = useRowColorRules();
  const staleCount = useMemo(() => {
    const now = Date.now();
    return sorted.filter((item) => isWorkItemStale(item, staleThresholdDays, now)).length;
  }, [sorted, staleThresholdDays]);

  const displayed = useMemo(() => {
    const hasFilters = (Object.keys(columnFilters) as FilterableColumn[]).some(
      (col) => columnFilters[col] !== undefined,
    );
    if (!hasFilters && !state.staleOnly) return sorted;
    const now = Date.now();
    return sorted.filter((item) => {
      if (state.staleOnly && !isWorkItemStale(item, staleThresholdDays, now)) return false;
      for (const col of Object.keys(columnFilters) as FilterableColumn[]) {
        const activeValues = columnFilters[col];
        if (!activeValues) continue;
        if (!activeValues.has(FILTERABLE_COLUMNS[col](item))) return false;
      }
      return true;
    });
  }, [sorted, columnFilters, state.staleOnly, staleThresholdDays]);

  const { selectedIndex, setSelectedIndex, selectedRow: selectedItem } =
    useKeyedGridSelection(props.list, displayed, workItemSummaryKey);
  const customPreviewFieldRefs = useMemo(
    () => customPreviewFields.map((field) => field.referenceName),
    [customPreviewFields],
  );
  const customPreviewFieldSignature = customPreviewFieldRefs.join("|");
  const resultKeysSignature = useMemo(
    () => results.map((item) => workItemSummaryKey(item)).join("|"),
    [results],
  );

  const previewQuery = useQuery({
    queryKey: workItemQueryKeys.preview(
      selectedItem?.organizationId,
      selectedItem?.projectId,
      selectedItem?.id,
      customPreviewFieldSignature,
    ),
    queryFn: async (context) => {
      await whenSettled({ list: "work-item", id: selectedItem?.id }, context);
      return loadWorkItemPreview(queryClient, context.queryKey, {
        organizationId: selectedItem?.organizationId,
        projectId: selectedItem?.projectId ?? "",
        workItemId: selectedItem?.id ?? 0,
        customFields: customPreviewFieldRefs,
      });
    },
    enabled: !!selectedItem,
    staleTime: 30_000,
  });

  const checkedItems = useMemo(
    () => displayed.filter((item) => checkedIds.has(`${item.organizationId}:${item.projectId}:${item.id}`)),
    [displayed, checkedIds],
  );

  const bulk = useBulkActions({
    checkedItems,
    queryClient,
    setItemOverrides,
    setCheckedIds,
    setLastCheckedIndex,
  });

  // ─── Unread tracking ──────────────────────────────────────────────────────

  const [unreadKeys, setUnreadKeys] = useState<Set<string>>(new Set());
  const unreadDemoSeededRef = useRef(false);
  const activitySignature = useMemo(
    () =>
      results
        .map((item) => `${workItemUnreadKey(item.organizationId, item.id)}:${item.changedDate ?? ""}`)
        .join("|"),
    [results],
  );

  useEffect(() => {
    if (!unreadDemoSeededRef.current && !isTauriRuntime()) {
      unreadDemoSeededRef.current = true;
      const candidate = results.find((item) => item.changedDate);
      if (candidate) {
        seedDemoUnread(
          workItemUnreadKey(candidate.organizationId, candidate.id),
          "2000-01-01T00:00:00Z",
        );
      }
    }
    setUnreadKeys(
      reconcileUnread(
        results.map((item) => ({
          key: workItemUnreadKey(item.organizationId, item.id),
          changedDate: item.changedDate,
        })),
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activitySignature]);

  useEffect(() => {
    if (!selectedItem) return;
    recordRecentWorkItem(selectedItem);
    const key = workItemUnreadKey(selectedItem.organizationId, selectedItem.id);
    if (unreadKeys.has(key)) {
      markWorkItemRead(key, selectedItem.changedDate);
      setUnreadKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedItem]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      for (const item of [displayed[selectedIndex - 1], displayed[selectedIndex + 1]]) {
        if (!item) continue;
        void queryClient.prefetchQuery({
          queryKey: workItemQueryKeys.preview(
            item.organizationId,
            item.projectId,
            item.id,
            customPreviewFieldSignature,
          ),
          queryFn: () =>
            getWorkItemPreview({
              organizationId: item.organizationId,
              projectId: item.projectId,
              workItemId: item.id,
              customFields: customPreviewFieldRefs,
            }),
          staleTime: 30_000,
        });
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [customPreviewFieldRefs, customPreviewFieldSignature, displayed, queryClient, selectedIndex]);

  useEffect(() => {
    if (autoFocus && !hasBlockingViewSwitchOverlay()) containerRef.current?.focus();
  }, [autoFocus, containerRef]);

  useEffect(() => {
    const previous = previousResultKeysRef.current;
    previousResultKeysRef.current = resultKeysSignature;
    if (previous === null || previous === resultKeysSignature) return;
    setCheckedIds(new Set());
    setLastCheckedIndex(null);
    setOpenFilterCol(null);
  }, [previousResultKeysRef, resultKeysSignature, setCheckedIds, setLastCheckedIndex, setOpenFilterCol]);

  const {
    onFocusCapture: handleGridFocusCapture,
    onBlurCapture: handleGridBlurCapture,
  } = useGridFocusRestoration({
    containerRef,
    restoreSignature: `${resultKeysSignature}#${selectedIndex}`,
    restoreFocus: () => {
      const count = displayed.length;
      if (count === 0) return false;
      const index = Math.max(0, Math.min(selectedIndex, count - 1));
      const scroller = gridScrollRef.current;
      if (scroller) scrollGridRowIntoView(scroller, index, WI_GRID_ROW_HEIGHT, count);
      const node = rowRefs.current[index];
      if (!node) return false;
      node.focus({ preventScroll: true });
      return true;
    },
  });

  // ─── Handlers ─────────────────────────────────────────────────────────────

  // Stable: the memoized preview panel receives it as a prop.
  const handlePreviewUpdated = useCallback((preview: WorkItemPreview) => {
    const key = workItemSummaryKey(preview);
    // The user's own edit is not news to them once a sync brings it back.
    markWorkItemRead(workItemUnreadKey(preview.organizationId, preview.id), preview.changedDate);
    setItemOverrides((current) => {
      const next = new Map(current);
      next.set(key, {
        title: preview.title,
        tags: preview.tags,
        assignedTo: preview.assignedTo,
        changedDate: preview.changedDate,
        state: preview.state,
        workItemType: preview.workItemType,
      });
      return next;
    });
  }, [setItemOverrides]);

  function moveSelection(index: number) {
    const next = Math.max(0, Math.min(index, displayed.length - 1));
    parkGridFocus(rowRefs.current[next]);
    setSelectedIndex(next);
    const scroller = gridScrollRef.current;
    if (scroller) scrollGridRowIntoView(scroller, next, WI_GRID_ROW_HEIGHT, displayed.length);
    window.setTimeout(() => rowRefs.current[next]?.focus({ preventScroll: true }), 0);
  }

  const { handleCheckboxChange, selectRangeTo, toggleSelectionAt, clearCheckedIds } =
    useWiRowSelection({
      displayed,
      selectedIndex,
      lastCheckedIndex,
      setCheckedIds,
      setLastCheckedIndex,
    });

  function openFilter(col: FilterableColumn, anchorEl: HTMLButtonElement) {
    filterButtonRef.current = anchorEl;
    setFilterAnchorRect(anchorEl.getBoundingClientRect());
    setOpenFilterCol(col);
  }

  function toggleFilter(col: FilterableColumn, value: string) {
    const allValues = columnUniqueValues[col] ?? [];
    setColumnFilters((prev) => {
      const current = prev[col];
      if (!current) {
        const next = new Set(allValues.filter((v) => v !== value));
        return { ...prev, [col]: next };
      }
      const next = new Set(current);
      if (next.has(value)) {
        next.delete(value);
      } else {
        next.add(value);
        // Not a size comparison: a saved filter can hold values no row has now.
        if (allValues.every((candidate) => next.has(candidate))) {
          const { [col]: _, ...rest } = prev;
          return rest;
        }
      }
      return { ...prev, [col]: next };
    });
  }

  function clearColumnFilter(col: FilterableColumn) {
    setColumnFilters((prev) => {
      const { [col]: _, ...rest } = prev;
      return rest;
    });
  }

  function uncheckAllColumnFilter(col: FilterableColumn) {
    setColumnFilters((prev) => ({ ...prev, [col]: new Set<string>() }));
  }

  function clearAllFilters() {
    setColumnFilters({});
    state.setStaleOnly(false);
    setOpenFilterCol(null);
    setFilterAnchorRect(null);
    onClearExternalFilters?.();
  }

  const handleKeyDown = createWiKeyHandler({
    selectedIndex,
    displayed,
    checkedIds,
    checkedItems,
    visibleColumns,
    extraColumns,
    extraColumnLabel,
    openFilterCol,
    triageScope,
    snoozeEnabled,
    snoozeTargetRef,
    rowRefs,
    moveSelection,
    setOpenFilterCol,
    setFilterAnchorRect,
    setBulkAssignOpen: bulk.setBulkAssignOpen,
    setBulkStateOpen: bulk.setBulkStateOpen,
    setBulkPriorityOpen: bulk.setBulkPriorityOpen,
    setColumnMenuRect,
    setCopyToast,
    setFocusCommentRequest, setResultCommentRequest,
    setTriageVersion,
    setSnoozeAnchorRect,
    setOpenAssigneeRequest,
    setOpenStateRequest,
    setOpenPriorityRequest,
    setOpenFieldRequest,
    handleCheckboxChange,
    clearCheckedIds,
    selectRangeTo,
  });

  const columnFilterCount = activeColumnFilterCount(columnFilters);
  const activeFilterCount = Math.max(0, activeExternalFilterCount) + columnFilterCount;
  const hasActiveColumnFilters = columnFilterCount > 0;
  const showBlockingLoading = loading && sorted.length === 0;

  return {
    selectedIndex, setSelectedIndex,
    archivedKeys, sorted, displayed, columnUniqueValues,
    staleThresholdDays, rowColorRules, staleCount,
    selectedItem, previewQuery, checkedItems, bulk, unreadKeys,
    activeFilterCount, hasActiveColumnFilters, showBlockingLoading,
    handleKeyDown, handleGridFocusCapture, handleGridBlurCapture,
    moveSelection, handleCheckboxChange, selectRangeTo, toggleSelectionAt, clearCheckedIds,
    openFilter, toggleFilter, clearColumnFilter, uncheckAllColumnFilter, clearAllFilters,
    handlePreviewUpdated,
  };
}
