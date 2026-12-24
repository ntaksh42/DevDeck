import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  commandErrorMessage,
  getAppSettings,
  listMyCreatedPullRequests,
  listMyReviewPullRequests,
  prLocator,
  snoozeItems,
  submitPullRequestVote,
  type ReviewPullRequestSummary,
} from '@/lib/azdoCommands';
import { useActiveOrganizationId } from '@/lib/useActiveConnection';
import { pushToast } from '@/lib/toast';
import { recordUsage } from '@/lib/usageStats';
import { useExperimentalFlags } from '@/features/settings/useExperimentalFlags';
import { matchesAllSearchTerms, splitSearchTerms } from '@/lib/utils';
import { useGridColumns } from '@/lib/useGridColumns';
import { useColumnVisibility } from '@/lib/useColumnVisibility';
import { useSnoozedCount } from '@/lib/useSnoozedCount';
import { useGridVirtualizer } from '@/lib/useGridVirtualizer';
import * as created from './myPullRequestsTypes';
import { toReviewSummary } from './toReviewSummary';
const EMPTY_PRS: ReviewPullRequestSummary[] = [];
import {
  activeColumnFilterCount,
  applyColumnFilters,
  columnFilterUniqueValues,
  toggleColumnFilterValue,
} from '@/lib/columnFilters';
import { activeArchivedKeys } from '@/lib/triage';
import { recordOwnVote } from './reviewReturnTracking';
import { useReviewBadges } from './useReviewBadges';
import {
  compareReviewPrs,
  DEFAULT_REVIEW_STALE_THRESHOLD_DAYS,
  defaultSortDirection,
  loadMyReviewsGridViewState,
  reviewTriageKey,
  reviewTriageSnapshot,
  storeMyReviewsGridViewState,
} from './myReviewsHelpers';
import {
  DEFAULT_PR_GRID_COLUMN_WIDTHS,
  FILTERABLE_COLUMNS,
  PR_GRID_COLUMN_MAX_WIDTHS,
  PR_GRID_COLUMN_MIN_WIDTHS,
  PR_GRID_COLUMN_WIDTHS_STORAGE_KEY,
  PR_GRID_KEYS,
  PR_GRID_OVERSCAN,
  PR_GRID_REQUIRED_COLUMNS,
  PR_GRID_ROW_HEIGHT,
  type FilterableColumn,
  type MyReviewsSelectRequest,
  type ReviewGroupBy,
  type GridSection,
  type SortKey,
  type SortState,
} from './myReviewsTypes';
import { buildReviewRows, compareReviewGroups, reviewGroupKeyOf } from './myReviewsGrouping';
import { useReviewGroupReorder } from './useReviewGroupReorder';
import { useMyReviewsSelectionState } from './useMyReviewsSelectionState';

function selectAuthoredRows(data: Awaited<ReturnType<typeof listMyCreatedPullRequests>>) {
  return data.pullRequests.map(toReviewSummary);
}

export function useMyReviewsGrid({
  authored = false,
  selectRequest,
  onSelectRequestHandled,
}: {
  authored?: boolean;
  selectRequest?: MyReviewsSelectRequest | null;
  onSelectRequestHandled?: () => void;
}) {
  const initialViewState = useMemo(() => loadMyReviewsGridViewState(authored), [authored]);

  // ── State ──────────────────────────────────────────────────────────────────
  // The app points at a single active connection chosen in Settings.
  const organizationId = useActiveOrganizationId();
  const [showSnoozed, setShowSnoozed] = useState(false);
  const [snoozeAnchorRect, setSnoozeAnchorRect] = useState<DOMRect | null>(null);
  const snoozeTargetRef = useRef<ReviewPullRequestSummary[]>([]);
  // The filter text intentionally resets when the view is left (remount on nav).
  const [textFilter, setTextFilter] = useState('');
  const [collapsedSections, setCollapsedSections] = useState<Set<GridSection>>(
    initialViewState.collapsedSections,
  );
  const [groupOrder, setGroupOrder] = useState(initialViewState.groupOrder);
  const [groupBy, setGroupBy] = useState<ReviewGroupBy>(initialViewState.groupBy);
  const [collapsedRepos, setCollapsedRepos] = useState<Set<string>>(
    initialViewState.collapsedRepos,
  );
  const collapsedGroups: ReadonlySet<string> =
    groupBy === 'repository' ? collapsedRepos : collapsedSections;
  const [showDrafts, setShowDrafts] = useState(initialViewState.showDrafts);
  const [sort, setSort] = useState<SortState>(initialViewState.sort);
  const [columnFilters, setColumnFilters] = useState<
    Partial<Record<FilterableColumn, Set<string>>>
  >(initialViewState.columnFilters);
  const [openFilterCol, setOpenFilterCol] = useState<FilterableColumn | null>(null);
  const [filterAnchorRect, setFilterAnchorRect] = useState<DOMRect | null>(null);
  const filterButtonRef = useRef<HTMLElement | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [triageVersion, setTriageVersion] = useState(0);
  const [copyToast, setCopyToast] = useState<string | null>(null);
  const [maximized, setMaximized] = useState(false);
  const [columnMenuRect, setColumnMenuRect] = useState<DOMRect | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const filterInputRef = useRef<HTMLInputElement | null>(null);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);

  // ── Queries ────────────────────────────────────────────────────────────────
  const inbox = useQuery({
    queryKey: ['myReviews', organizationId],
    queryFn: () => listMyReviewPullRequests({ organizationId }),
    enabled: !authored && !!organizationId,
    staleTime: 5 * 60_000,
  });
  const mine = useQuery({
    queryKey: ['myCreatedPullRequests', organizationId],
    queryFn: () => listMyCreatedPullRequests({ organizationId }),
    enabled: authored && !!organizationId,
  });
  const query = authored ? mine : inbox;
  const settingsQuery = useQuery({
    queryKey: ['appSettings'],
    queryFn: getAppSettings,
    staleTime: 5 * 60_000,
  });
  const staleThresholdDays =
    settingsQuery.data?.reviewStaleThresholdDays ?? DEFAULT_REVIEW_STALE_THRESHOLD_DAYS;
  const queryClient = useQueryClient();
  const snoozedCount = useSnoozedCount('pull_request', organizationId);
  const experimental = useExperimentalFlags();
  const voteMutation = useMutation({
    mutationFn: submitPullRequestVote,
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['myCreatedPullRequests'] });
      void queryClient.invalidateQueries({ queryKey: ['myReviews', organizationId] });
      // The preview reads "Your vote" from the PR's review, cached separately.
      void queryClient.invalidateQueries({
        queryKey: ['prReview', variables.organizationId, variables.repositoryId, variables.pullRequestId],
      });
    },
  });
  const snoozeMutation = useMutation({
    mutationFn: snoozeItems,
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['myCreatedPullRequests'] });
      void queryClient.invalidateQueries({ queryKey: ['myReviews'] });
      void queryClient.invalidateQueries({ queryKey: ['snoozedItems', 'pull_request'] });
      setCopyToast(`Snoozed ${variables.length} PR${variables.length === 1 ? '' : 's'}`);
      setTimeout(() => setCopyToast(null), 1500);
    },
    onError: (error) => {
      setCopyToast(`Snooze failed: ${commandErrorMessage(error)}`);
      setTimeout(() => setCopyToast(null), 3000);
    },
  });

  // ── Column hooks ───────────────────────────────────────────────────────────
  const keys: SortKey[] = authored ? created.GRID_KEYS : PR_GRID_KEYS;
  const { visibleColumns, toggleColumn, moveColumn, reorderColumn, resetColumns } = useColumnVisibility({
    keys,
    requiredColumns: PR_GRID_REQUIRED_COLUMNS,
    initialColumns: initialViewState.visibleColumns,
  });
  // Status groups already separate rows by vote, so omit redundant My Vote when grouped by status
  // unless actively filtered, freeing horizontal room for PR titles.
  const effectiveVisibleColumns = useMemo(
    () =>
      !authored && groupBy === 'status' && !columnFilters.myVote
        ? visibleColumns.filter((k) => k !== 'myVote')
        : visibleColumns,
    [authored, groupBy, columnFilters.myVote, visibleColumns],
  );
  const {
    template: COLS,
    minWidth: gridMinWidth,
    autoWidths: autoColumnWidths,
    resetWidths: resetColumnWidths,
    gridRef, shownColumns,
    resizeProps: columnResizeProps,
  } = useGridColumns({
    keys,
    visibleColumns: effectiveVisibleColumns,
    flexibleKey: 'title',
    // The preview names the author and repository too. Keep filtered columns visible.
    autoHide: authored ? ['targetRefName', 'creationDate'] : ['targetRefName', 'myIsRequired', 'creationDate', 'reviewAge', ...(columnFilters.createdBy ? [] : ['createdBy' as const]), ...(columnFilters.repositoryName ? [] : ['repositoryName' as const])],
    flexibleRoom: 280,
    keepWidth: ['pullRequestId'],
    defaults: authored ? created.DEFAULT_COLUMN_WIDTHS : DEFAULT_PR_GRID_COLUMN_WIDTHS,
    min: authored ? created.COLUMN_MIN_WIDTHS : PR_GRID_COLUMN_MIN_WIDTHS,
    max: authored ? created.COLUMN_MAX_WIDTHS : PR_GRID_COLUMN_MAX_WIDTHS,
    storageKey: authored ? created.COLUMN_WIDTHS_STORAGE_KEY : PR_GRID_COLUMN_WIDTHS_STORAGE_KEY,
  });

  // ── Derived data ───────────────────────────────────────────────────────────
  const allPrs = useMemo(() => authored
    ? (mine.data ? selectAuthoredRows(mine.data) : EMPTY_PRS)
    : inbox.data ?? EMPTY_PRS, [authored, mine.data, inbox.data]);

  const filterSuggestionPool = useMemo(() => {
    const values = new Set<string>();
    for (const pr of allPrs) {
      if (pr.repositoryName) values.add(pr.repositoryName);
      if (authored) { values.add(pr.title); values.add(pr.targetRefName); }
      else if (pr.createdBy) values.add(pr.createdBy);
    }
    return [...values];
  }, [allPrs, authored]);

  const { returnedKeys, setReturnedKeys, updatedKeys, setUpdatedKeys } = useReviewBadges(authored ? undefined : inbox.data, organizationId);
  const triageScope = `${authored ? 'myPullRequests' : 'myReviews'}:${organizationId}`;
  const archivedKeys = useMemo(() => {
    const snapshots = new Map(
      allPrs.map((pr) => [reviewTriageKey(pr), reviewTriageSnapshot(pr)]),
    );
    return activeArchivedKeys(triageScope, snapshots);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allPrs, triageScope, triageVersion]);

  const baseFiltered = useMemo(() => {
    const terms = splitSearchTerms(textFilter);
    return allPrs.filter((pr) => {
      if (archivedKeys.has(reviewTriageKey(pr)) !== showDone) return false;
      if (!showDrafts && pr.isDraft) return false;
      if (
        !matchesAllSearchTerms(terms, [
          `!${pr.pullRequestId}`,
          `#${pr.pullRequestId}`, // accept both ! and # in text filter; "77" still matches
          pr.repositoryName,
          pr.title,
          authored ? '' : pr.createdBy,
          pr.targetRefName,
          authored ? '' : pr.myVoteLabel,
        ])
      )
        return false;
      return true;
    });
  }, [authored, allPrs, archivedKeys, showDone, textFilter, showDrafts]);

  const columnUniqueValues = useMemo(
    () => columnFilterUniqueValues(baseFiltered, FILTERABLE_COLUMNS),
    [baseFiltered],
  );
  const filtered = useMemo(
    () => applyColumnFilters(baseFiltered, columnFilters, FILTERABLE_COLUMNS),
    [baseFiltered, columnFilters],
  );

  const groupRanks = useMemo(
    () => new Map(groupOrder[groupBy].map((key, index) => [key, index])),
    [groupOrder, groupBy],
  );
  const sortedPrs = useMemo(
    () =>
      filtered.slice().sort((a, b) => {
        const groupDelta = compareReviewGroups(a, b, groupBy, groupRanks);
        if (groupDelta !== 0) return groupDelta;
        const result = compareReviewPrs(a, b, sort.key);
        return sort.direction === 'asc' ? result : -result;
      }),
    [filtered, sort, groupBy, groupRanks],
  );

  const { reviewRows, prFlatIndexes } = useMemo(
    () => buildReviewRows(sortedPrs, groupBy, collapsedGroups),
    [sortedPrs, groupBy, collapsedGroups],
  );

  // Virtualizer — must come after reviewRows is computed.
  const {
    scrollerRef, scrollerEl,
    firstRow: firstVirtualRow,
    lastRow: lastVirtualRow,
    topPadding: virtualTopPadding,
    bottomPadding: virtualBottomPadding,
    totalHeight: virtualTotalHeight,
    scrollRowIntoView,
  } = useGridVirtualizer({
    rowCount: reviewRows.length,
    rowHeight: PR_GRID_ROW_HEIGHT,
    overscan: PR_GRID_OVERSCAN,
  });

  const virtualRows = reviewRows.slice(firstVirtualRow, lastVirtualRow);
  const { groupReorderProps, hasGroupReorderFocus } = useReviewGroupReorder({
    allPrs, groupBy, setGroupOrder, reviewRows, scrollerEl, scrollRowIntoView,
  });

  const visibleSortedIndexes = useMemo(() => {
    const result: number[] = [];
    sortedPrs.forEach((pr, index) => {
      if (!collapsedGroups.has(reviewGroupKeyOf(pr, groupBy))) result.push(index);
    });
    return result;
  }, [sortedPrs, groupBy, collapsedGroups]);

  const resultKeysSignature = useMemo(
    () =>
      sortedPrs
        .map((pr) => `${pr.organizationId}-${pr.repositoryId}-${pr.pullRequestId}`)
        .join('|'),
    [sortedPrs],
  );

  // ── Selection sub-hook ─────────────────────────────────────────────────────
  const selection = useMyReviewsSelectionState({
    sortedPrs,
    visibleSortedIndexes,
    prFlatIndexes,
    scrollRowIntoView,
    containerRef,
    rowRefs,
    returnedKeys,
    setReturnedKeys,
    setUpdatedKeys,
    resultKeysSignature,
    hasGroupReorderFocus,
    organizationId,
    selectRequest,
    onSelectRequestHandled,
    onClearForSelectRequest: () => {
      setTextFilter('');
      setColumnFilters({});
      setShowDrafts(true);
      setShowDone(false);
      setShowSnoozed(false);
      setCollapsedSections(new Set());
      setCollapsedRepos(new Set());
    },
  });

  // ── Effects ────────────────────────────────────────────────────────────────
  useEffect(() => {
    storeMyReviewsGridViewState({
      groupOrder, collapsedSections, collapsedRepos,
      columnFilters,
      groupBy,
      organizationId,
      showDrafts,
      sort,
      visibleColumns,
    }, authored);
  }, [authored, groupOrder, collapsedSections, collapsedRepos, columnFilters, groupBy, organizationId, showDrafts, sort, visibleColumns]);

  useEffect(() => {
    containerRef.current?.focus();
  }, []);

  // ── Handlers ───────────────────────────────────────────────────────────────
  function toggleSection(key: string) {
    const toggle = <T extends string>(prev: Set<T>) => {
      const next = new Set(prev);
      if (next.has(key as T)) next.delete(key as T);
      else next.add(key as T);
      return next;
    };
    if (groupBy === 'repository') setCollapsedRepos(toggle);
    else setCollapsedSections(toggle);
  }

  function submitVote(pr: (typeof sortedPrs)[number], vote: -10 | -5 | 0 | 5 | 10, label: string) {
    if (voteMutation.isPending) return;
    voteMutation.mutate(
      { ...prLocator(pr), vote },
      {
        onSuccess: () => {
          if (!authored) recordOwnVote(reviewTriageKey(pr), vote);
          recordUsage('votes', experimental.usageStats);
          setCopyToast(`Voted: ${label}`);
          setTimeout(() => setCopyToast(null), 1500);
        },
        onError: (error) => {
          const message = `Vote failed: ${commandErrorMessage(error)}`;
          if (experimental.retryToasts) { pushToast(message, () => submitVote(pr, vote, label)); return; }
          setCopyToast(message);
          setTimeout(() => setCopyToast(null), 3000);
        },
      },
    );
  }
  function voteSelected(vote: -10 | -5 | 0 | 5 | 10, label: string) {
    const pr = sortedPrs[selection.selectedIndex];
    if (pr) submitVote(pr, vote, label);
  }

  function applySnooze(snoozeUntil: string) {
    const targets = snoozeTargetRef.current;
    if (targets.length > 0) {
      snoozeMutation.mutate(targets.map((target) => ({
        organizationId,
        itemType: 'pull_request',
        itemKey: `${target.repositoryId}:${target.pullRequestId}`,
        snoozeUntil,
      })));
    }
    setSnoozeAnchorRect(null);
  }

  function openFilter(col: FilterableColumn, anchorEl: HTMLButtonElement) {
    filterButtonRef.current = anchorEl;
    setFilterAnchorRect(anchorEl.getBoundingClientRect());
    setOpenFilterCol(col);
  }

  function toggleFilter(col: FilterableColumn, value: string) {
    const allValues = columnUniqueValues[col] ?? [];
    setColumnFilters((prev) => toggleColumnFilterValue(prev, col, value, allValues));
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
    setTextFilter('');
    setColumnFilters({});
    setOpenFilterCol(null);
    setFilterAnchorRect(null);
  }

  /** Back from the Done / Snoozed list to the open one, keeping keyboard focus in the grid. */
  function leaveStateView() {
    setShowDone(false);
    setShowSnoozed(false);
    window.setTimeout(() => selection.focusRow(selection.selectedIndex), 0);
  }

  function applySort(column: SortKey) {
    setSort((current) => {
      if (current.key !== column) {
        return { key: column, direction: defaultSortDirection(column) };
      }
      return { key: column, direction: current.direction === 'asc' ? 'desc' : 'asc' };
    });
  }

  // ── Presentation values ────────────────────────────────────────────────────
  const { visiblePrs, noVoteCount } = useMemo(() => {
    const visiblePrs = allPrs.filter(
      (pr) => (showDrafts || !pr.isDraft) && !archivedKeys.has(reviewTriageKey(pr)),
    );
    return { visiblePrs, noVoteCount: visiblePrs.reduce((n, pr) => n + Number(pr.myVote === 0), 0) };
  }, [allPrs, showDrafts, archivedKeys]);
  const columnFilterCount = activeColumnFilterCount(columnFilters);
  const activeFilterCount = (textFilter.trim() ? 1 : 0) + columnFilterCount;
  const isFiltered = activeFilterCount > 0;

  return {
    keys, authored, warnings: authored ? mine.data?.warnings : undefined,
    // queries
    query, queryClient, staleThresholdDays, snoozeMutation,
    // grid layout
    COLS, gridMinWidth, columnResizeProps, autoColumnWidths, resetColumnWidths, gridRef, scrollerRef,
    virtualTopPadding, virtualBottomPadding, virtualTotalHeight, virtualRows,
    maximized, setMaximized,
    columnMenuRect, setColumnMenuRect,
    // filter / sort state
    organizationId,
    textFilter, setTextFilter,
    showDrafts, setShowDrafts,
    sort, collapsedGroups, columnFilters,
    groupBy, setGroupBy,
    openFilterCol, setOpenFilterCol,
    filterAnchorRect, setFilterAnchorRect,
    filterButtonRef, filterInputRef,
    showDone, setShowDone, showSnoozed, setShowSnoozed, snoozedCount, leaveStateView,
    // columns
    visibleColumns, shownColumns, toggleColumn, moveColumn, reorderColumn, resetColumns,
    // data
    allPrs, sortedPrs, filterSuggestionPool, columnUniqueValues,
    returnedKeys, updatedKeys, triageScope, triageVersion, setTriageVersion, archivedKeys, reviewRows,
    visibleSortedIndexes,
    // snooze
    snoozeTargetRef, snoozeAnchorRect, setSnoozeAnchorRect,
    // refs / toast
    containerRef, rowRefs, copyToast, setCopyToast,
    // presentation
    visiblePrs, noVoteCount, activeFilterCount, isFiltered,
    // handlers
    groupReorderProps, toggleSection, voteSelected, applySnooze, openFilter,
    toggleFilter, clearColumnFilter, uncheckAllColumnFilter, clearAllFilters, applySort,
    // selection (spread from sub-hook)
    ...selection,
  };
}
