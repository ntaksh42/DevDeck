import { useEffect, useRef, useMemo, useState, type ReactNode } from 'react';
import { type PullRequestSummary } from '@/lib/azdoCommands';
import {
  clamp,
  isEditableTarget,
  focusFilterInput,
  focusPrimaryGrid,
  focusPrimaryPreview,
  markdownLink,
  hasTextSelectionWithin,
} from '@/lib/utils';
import { useGridColumns } from '@/lib/useGridColumns';
import { useColumnVisibility } from '@/lib/useColumnVisibility';
import { useGridVirtualizer } from '@/lib/useGridVirtualizer';
import { useRangeSelection } from '@/lib/useRangeSelection';
import { copyRowsAsLinks, copyRowsAsTable } from '@/lib/clipboardTable';
import { prLinkTarget, prSearchCopyColumns } from './prCopyColumns';
import { openExternalUrl } from '@/lib/openExternal';
import { recordRecentPullRequest } from '@/lib/recentItems';
import { parkGridFocus } from '@/lib/parkGridFocus';
import { usePendingRowFocus } from '@/lib/usePendingRowFocus';
import { ColumnVisibilityMenu } from '@/components/ColumnVisibilityMenu';
import { useColumnDrag } from '@/lib/columnDrag';
import { LoadingState, PreviewEmptyState, SEARCH_EMPTY_HINT } from '@/components/StateDisplay';
import { ActiveFilters } from '@/components/ActiveFilters';
import { DockFilterBar, DockFilterInput, useDockFilter } from '@/components/DockFilterBar';
import { ListStatusBar } from '@/components/ListStatusBar';
import { ColumnFilterDropdown } from '@/components/ColumnFilterDropdown';
import {
  activeColumnFilterCount,
  applyColumnFilters,
  columnFilterUniqueValues,
  toggleColumnFilterValue,
} from '@/lib/columnFilters';
import { columnFilterNotes, prAgentList, usePrReviewPanels } from './usePrReviewPanels';
import { DockableWorkspace, type DockablePanelSpec } from '@/components/DockableWorkspace';
import { MemoPrSearchRow } from './MemoPrSearchRow';
import { PrSearchGridHeader } from './PrSearchGridHeader';
import { PrSearchProgressControls, PrSearchSort, type PrSearchProgressState } from './PrSearchProgress';
import { usePrSearchSelection } from './usePrSearchSelection';
import {
  type PrSearchFilterableColumn,
  PR_SEARCH_KEYS,
  PR_SEARCH_COLUMN_LABELS,
  PR_SEARCH_REQUIRED_COLUMNS,
  PR_SEARCH_VISIBLE_COLUMNS_STORAGE_KEY,
  PR_SEARCH_FILTERABLE_COLUMNS,
  DEFAULT_PR_SEARCH_COLUMN_WIDTHS,
  PR_SEARCH_COLUMN_MIN_WIDTHS,
  PR_SEARCH_COLUMN_MAX_WIDTHS,
  PR_SEARCH_COLUMN_WIDTHS_STORAGE_KEY,
  PR_SEARCH_ROW_HEIGHT,
  PR_SEARCH_OVERSCAN,
  DEFAULT_PR_SEARCH_PREVIEW_WIDTH,
  MIN_PR_SEARCH_PREVIEW_WIDTH,
  MAX_PR_SEARCH_PREVIEW_WIDTH,
  PR_SEARCH_PREVIEW_WIDTH_STORAGE_KEY,
  toReviewSummary,
} from './PrSearchTypes';

export function PullRequestResults({
  activeExternalFilterCount = 0,
  emptyContent,
  loading,
  onClearExternalFilters,
  results,
  searched,
  truncated = false,
  total = 0,
  filterResetKey,
  failed = false,
  progress, sortBy, onSortChange,
}: {
  activeExternalFilterCount?: number;
  /** Replaces the default "Run a search" empty state (e.g. recent searches). */
  emptyContent?: ReactNode;
  loading: boolean;
  onClearExternalFilters?: () => void;
  results: PullRequestSummary[];
  searched: boolean;
  truncated?: boolean;
  total?: number;
  filterResetKey?: number;
  failed?: boolean;
  progress?: PrSearchProgressState;
  sortBy?: import("./PrSearchTypes").PrSearchSortBy;
  onSortChange?: (value: import("./PrSearchTypes").PrSearchSortBy) => void;
}) {
  const [columnFilters, setColumnFilters] = useState<Partial<Record<PrSearchFilterableColumn, Set<string>>>>({});
  const [textFilter, setTextFilter] = useState("");
  const textFilterInputRef = useRef<HTMLInputElement | null>(null);
  const textFilterBar = useDockFilter(textFilterInputRef, () => rowRefs.current[selectedIndex]?.focus());
  const [openFilterCol, setOpenFilterCol] = useState<PrSearchFilterableColumn | null>(null);
  const [filterAnchorRect, setFilterAnchorRect] = useState<DOMRect | null>(null);
  // The filter button that opened the dropdown, so focus can return to it on close.
  const filterButtonRef = useRef<HTMLElement | null>(null);
  const { visibleColumns, toggleColumn, moveColumn, reorderColumn, resetColumns } = useColumnVisibility({
    keys: PR_SEARCH_KEYS,
    requiredColumns: PR_SEARCH_REQUIRED_COLUMNS,
    storageKey: PR_SEARCH_VISIBLE_COLUMNS_STORAGE_KEY,
  });
  const columnDrag = useColumnDrag(reorderColumn);
  const {
    template: columnTemplate,
    minWidth: gridMinWidth, autoWidths: autoColumnWidths,
    resetWidths: resetColumnWidths,
    gridRef, shownColumns,
    resizeProps: columnResizeProps,
  } = useGridColumns({
    keys: PR_SEARCH_KEYS,
    visibleColumns,
    flexibleKey: "title", autoHide: ["branch", "date"], keepWidth: ["pullRequestId"],
    defaults: DEFAULT_PR_SEARCH_COLUMN_WIDTHS,
    min: PR_SEARCH_COLUMN_MIN_WIDTHS,
    max: PR_SEARCH_COLUMN_MAX_WIDTHS,
    storageKey: PR_SEARCH_COLUMN_WIDTHS_STORAGE_KEY,
  });
  const [columnMenuRect, setColumnMenuRect] = useState<DOMRect | null>(null);
  const [copyToast, setCopyToast] = useState<string | null>(null);
  const [maximized, setMaximized] = useState(false);
  // Bumped by R: brings the Result tab forward and enters comment mode.
  const [resultCommentRequest, setResultCommentRequest] = useState(0);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const restoreFocusRef = useRef(false);
  const columnUniqueValues = useMemo(
    () => columnFilterUniqueValues(results, PR_SEARCH_FILTERABLE_COLUMNS),
    [results],
  );

  const filteredResults = useMemo(() => {
    const byCol = applyColumnFilters(results, columnFilters, PR_SEARCH_FILTERABLE_COLUMNS);
    const needle = textFilter.trim().toLowerCase();
    if (!needle) return byCol;
    return byCol.filter((pr) => `!${pr.pullRequestId} #${pr.pullRequestId} ${pr.title} ${pr.repositoryName} ${pr.createdBy ?? ""}`.toLowerCase().includes(needle));
  }, [columnFilters, results, textFilter]);

  const {
    scrollerRef, scrollerEl,
    firstRow: firstVirtualRow,
    lastRow: lastVirtualRow,
    topPadding: virtualTopPadding,
    bottomPadding: virtualBottomPadding,
    totalHeight: virtualTotalHeight,
    scrollRowIntoView,
  } = useGridVirtualizer({
    rowCount: filteredResults.length,
    rowHeight: PR_SEARCH_ROW_HEIGHT,
    overscan: PR_SEARCH_OVERSCAN,
  });
  const { selectedIndex, setSelectedIndex } = usePrSearchSelection(filteredResults, filterResetKey, scrollerEl);
  const virtualRows = filteredResults.slice(firstVirtualRow, lastVirtualRow);

  const columnFilterCount = activeColumnFilterCount(columnFilters);
  // Filters on the loaded rows, as opposed to the conditions of the search itself.
  const localFilterCount = columnFilterCount + (textFilter.trim() ? 1 : 0);
  const hasLocalFilters = localFilterCount > 0;
  const activeFilterCount = Math.max(0, activeExternalFilterCount) + localFilterCount;

  useEffect(() => {
    if (filterResetKey !== undefined) { setColumnFilters({}); setTextFilter(""); }
  }, [filterResetKey]);

  const countLabel = useMemo(() => {
    if (failed && results.length === 0) return "Search failed";
    if (progress?.progressive && searched) {
      const count = hasLocalFilters ? `${filteredResults.length} visible / ${results.length} found` : `${results.length} found`;
      const status = loading ? (progress.stopping ? "Stopping…" : "Searching…") : progress.complete ? "Search complete" : progress.hasMore ? "More to search" : "Partial results";
      return `${count} · ${progress.scannedCount.toLocaleString()} checked · ${status}`;
    }
    if (loading) return "Searching…";
    if (!searched) return "No search yet";
    // When the backend capped the result set, show the cap (e.g. "100+") so the
    // count does not read as the full match total.
    const shown = truncated ? `${results.length}+` : `${results.length}`;
    if (hasLocalFilters) {
      return `${filteredResults.length} of ${shown} items`;
    }
    const suffix = truncated ? ` (showing first ${results.length} of ${total}+)` : "";
    return `${shown} item${results.length === 1 ? "" : "s"}${suffix}`;
  }, [failed, filteredResults.length, hasLocalFilters, loading, results.length, searched, total, truncated, progress]);

  const selection = useRangeSelection({
    rows: filteredResults,
    keyOf: (pr) => `${pr.repositoryId}:${pr.pullRequestId}`,
    selectedIndex,
  });

  // `extend` grows the multi-selection from its anchor; otherwise the move
  // starts a fresh single-row selection.
  function moveSelectionTo(index: number, extend = false) {
    const next = clamp(index, 0, filteredResults.length - 1);
    parkGridFocus(rowRefs.current[next]);
    restoreFocusRef.current = true;
    scrollRowIntoView(next);
    setSelectedIndex(next);
    if (extend) selection.extendTo(next);
    else selection.clear();
  }

  function moveSelection(delta: number) {
    moveSelectionTo(selectedIndex + delta);
  }

  // Rows outside the virtual window unmount; refocus the selection once mounted.
  usePendingRowFocus(restoreFocusRef, rowRefs, selectedIndex);

  function openFilter(col: PrSearchFilterableColumn, anchorEl: HTMLButtonElement) {
    filterButtonRef.current = anchorEl;
    setFilterAnchorRect(anchorEl.getBoundingClientRect());
    setOpenFilterCol(col);
  }

  function toggleFilter(col: PrSearchFilterableColumn, value: string) {
    const allValues = columnUniqueValues[col] ?? [];
    setColumnFilters((prev) => toggleColumnFilterValue(prev, col, value, allValues));
    setSelectedIndex(0);
  }

  // Removes the column filter entirely, which means "show all" / (All).
  function clearColumnFilter(col: PrSearchFilterableColumn) {
    setColumnFilters((prev) => {
      const { [col]: _, ...rest } = prev;
      return rest;
    });
    setSelectedIndex(0);
  }

  // Unchecks every value for the column, leaving an explicit empty selection so
  // the user can then pick exactly the values they want.
  function uncheckAllColumnFilter(col: PrSearchFilterableColumn) {
    setColumnFilters((prev) => ({ ...prev, [col]: new Set<string>() }));
    setSelectedIndex(0);
  }

  function clearLocalFilters() {
    setTextFilter("");
    setColumnFilters({});
    setOpenFilterCol(null);
    setFilterAnchorRect(null);
    setSelectedIndex(0);
  }

  function clearAllFilters() {
    clearLocalFilters();
    // Searches again, so only when the search has conditions to drop.
    if (activeExternalFilterCount > 0) onClearExternalFilters?.();
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (isEditableTarget(e.target)) return;
    // Single-letter shortcuts must not swallow app-level chords (Ctrl+K etc.);
    // Ctrl+Enter stays grid-handled to open in Azure DevOps.
    if (e.ctrlKey || e.metaKey || e.altKey) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === "Enter") {
        e.preventDefault();
        const pr = filteredResults[selectedIndex];
        if (pr?.webUrl) openExternalUrl(pr.webUrl);
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "c" || e.key === "C") && !hasTextSelectionWithin(e.target)) {
        e.preventDefault();
        void (e.shiftKey ? copyRowsAsLinks(selection.selectedRows, prLinkTarget, setCopyToast) : copyRowsAsTable(selection.selectedRows, prSearchCopyColumns(visibleColumns), setCopyToast));
      }
      return;
    }
    if (e.key === "Escape" && openFilterCol) {
      e.preventDefault();
      setOpenFilterCol(null);
      setFilterAnchorRect(null);
      return;
    }
    if (e.key === "Escape" && selection.selectedKeys.size > 0) {
      e.preventDefault();
      selection.clear();
      return;
    }
    if (e.key === "/") {
      e.preventDefault();
      focusFilterInput();
      return;
    }
    if (e.key === "\\") {
      e.preventDefault();
      setMaximized((value) => !value);
      return;
    }
    if (filteredResults.length === 0) return;
    if (e.shiftKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      moveSelectionTo(selectedIndex + (e.key === "ArrowDown" ? 1 : -1), true);
      return;
    }
    if (e.key === "ArrowDown" || e.key === "j" || e.key === "J") { e.preventDefault(); moveSelection(1); }
    else if (e.key === "ArrowUp" || e.key === "k" || e.key === "K") { e.preventDefault(); moveSelection(-1); }
    else if (e.key === "Home") { e.preventDefault(); moveSelectionTo(0); }
    else if (e.key === "End") { e.preventDefault(); moveSelectionTo(filteredResults.length - 1); }
    else if (e.key === "PageDown") { e.preventDefault(); moveSelection(10); }
    else if (e.key === "PageUp") { e.preventDefault(); moveSelection(-10); }
    else if (e.key === "Enter" || e.key === "ArrowRight") { e.preventDefault(); focusPrimaryPreview(); }
    else if (e.key === "r" || e.key === "R") { e.preventDefault(); setResultCommentRequest((v) => v + 1); }
    else if (e.key === "o" || e.key === "O") {
      e.preventDefault();
      const pr = filteredResults[selectedIndex];
      if (pr?.webUrl) openExternalUrl(pr.webUrl);
    }
    else if (e.key === "c" || e.key === "C") {
      e.preventDefault();
      const pr = filteredResults[selectedIndex];
      if (pr?.webUrl) {
        void navigator.clipboard.writeText(pr.webUrl).then(() => {
          setCopyToast("URL copied");
          window.setTimeout(() => setCopyToast(null), 2000);
        });
      }
    }
    else if (e.key === "l" || e.key === "L") {
      e.preventDefault();
      const pr = filteredResults[selectedIndex];
      if (pr?.webUrl) {
        void navigator.clipboard
          .writeText(markdownLink(`!${pr.pullRequestId} ${pr.title}`, pr.webUrl))
          .then(() => {
            setCopyToast("Markdown link copied");
            window.setTimeout(() => setCopyToast(null), 2000);
          });
      }
    }
  }

  const selectedResult = filteredResults[selectedIndex] ?? null;
  const selectedPr = selectedResult ? toReviewSummary(selectedResult) : null;

  useEffect(() => {
    if (selectedResult) recordRecentPullRequest(selectedResult);
  }, [selectedResult]);

  const { anchor: reviewAnchor, secondary: reviewSecondary } = usePrReviewPanels({
    selectedPr,
    maximized,
    onToggleMaximize: () => setMaximized((value) => !value),
    resultCommentRequest,
    agentList: searched ? prAgentList("pr-search", "Pull request search results", filteredResults, () => [...columnFilterNotes(columnFilters), truncated && `Only the first ${results.length} of ${total} matches were loaded`]) : undefined,
  });

  const gridPane = (
      <div
        data-grid-focus-fallback="true"
        tabIndex={-1}
        className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-card"
        onKeyDown={(event) => {
          // Before any result exists there is no grid handler, so the pane itself
          // answers "/" (the empty state advertises it).
          if (event.target !== event.currentTarget || event.key !== "/") return;
          if (event.ctrlKey || event.metaKey || event.altKey) return;
          event.preventDefault();
          focusFilterInput();
        }}
      >
      {!searched && !loading ? (
        emptyContent ?? <PreviewEmptyState message="Run a search to load pull requests." hint={SEARCH_EMPTY_HINT} />
      ) : results.length === 0 && !loading ? (
        <div className="px-3 py-6 text-center text-sm text-muted-foreground">
          {failed ? "Search failed. Run Search to try again." : progress?.progressive && !progress.complete ? "No matches yet. More PRs remain to search, or some scopes need to be retried." : "No pull requests matched."}
        </div>
      ) : (
        <div
          role="grid"
          aria-label="Pull request search results"
          data-primary-grid="true"
          tabIndex={-1}
          className="flex min-h-0 flex-1 flex-col outline-none"
          onKeyDown={handleKeyDown}
        >
          <div ref={scrollerRef} className="min-h-0 flex-1 overflow-y-auto overflow-x-auto [overflow-anchor:none]">
          <div ref={gridRef} style={{ minWidth: gridMinWidth }}>
          <PrSearchGridHeader columns={shownColumns} template={columnTemplate} filters={columnFilters} resizeProps={columnResizeProps} columnDrag={columnDrag} onFilter={openFilter} />
          {loading && results.length === 0 ? (
            <LoadingState />
          ) : filteredResults.length === 0 ? (
            <div className="flex min-h-24 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
              <span>No results match the active filters.</span>
              <button
                type="button"
                onClick={() => { clearLocalFilters(); window.setTimeout(focusPrimaryGrid, 0); }}
                className="rounded border border-border px-2 py-0.5 text-xs hover:bg-secondary"
              >
                Clear filters
              </button>
            </div>
          ) : (
            <div style={{ minHeight: virtualTotalHeight }}>
              {virtualTopPadding > 0 ? <div style={{ height: virtualTopPadding }} /> : null}
              {virtualRows.map((pr, offset) => {
                const index = firstVirtualRow + offset;
                return (
                  <MemoPrSearchRow
                    key={`${pr.repositoryId}:${pr.pullRequestId}`}
                    index={index}
                    pr={pr}
                    focused={index === selectedIndex}
                    selected={selection.selectedKeys.size
                      ? selection.selectedKeys.has(`${pr.repositoryId}:${pr.pullRequestId}`)
                      : index === selectedIndex}
                    columnTemplate={columnTemplate}
                    visibleColumns={shownColumns}
                    rowRefs={rowRefs}
                    handleRowClick={selection.handleRowClick}
                    setSelectedIndex={setSelectedIndex}
                  />
                );
              })}
              {virtualBottomPadding > 0 ? <div style={{ height: virtualBottomPadding }} /> : null}
            </div>
          )}
          </div>
          </div>
        </div>
      )}
      <ListStatusBar
        summary={[countLabel, selection.isMultiSelect ? `${selection.selectedKeys.size} selected` : null]}
        filters={<ActiveFilters count={activeFilterCount} onClear={clearAllFilters} />}
        fitWidths={{ auto: autoColumnWidths, onFit: resetColumnWidths }}
        onColumns={searched && results.length > 0 ? setColumnMenuRect : undefined}
        helpSection="pr-search"
      ><PrSearchProgressControls progress={progress} loading={loading} /></ListStatusBar>
      </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <DockableWorkspace
        storageKey={`${PR_SEARCH_PREVIEW_WIDTH_STORAGE_KEY}:dockview:v2`}
        panels={[
          {
            id: 'grid', title: 'Pull requests', content: gridPane, minWidth: 480,
            headerActions: (
              <div className="flex items-center gap-2">
                {results.length > 0 ? (
                  <DockFilterBar label="Filter results" open={textFilterBar.open} onOpen={textFilterBar.onOpen} onClose={textFilterBar.onClose} inputRef={textFilterInputRef} hasValue={!!textFilter.trim()} chips={textFilter.trim() ? [{ label: `“${textFilter.trim()}”`, onEdit: textFilterBar.onOpen, onClear: () => setTextFilter("") }] : []}>
                    <DockFilterInput inputRef={textFilterInputRef} value={textFilter} onChange={setTextFilter} placeholder="Filter shown PRs…" ariaLabel="Filter shown pull requests" />
                  </DockFilterBar>
                ) : null}
                {sortBy && onSortChange ? <PrSearchSort value={sortBy} onChange={onSortChange} /> : null}
              </div>
            ),
          },
          {
            ...reviewAnchor,
            position: { relativeTo: 'grid', direction: 'right' },
            initialWidth: DEFAULT_PR_SEARCH_PREVIEW_WIDTH,
            minWidth: MIN_PR_SEARCH_PREVIEW_WIDTH,
            maxWidth: MAX_PR_SEARCH_PREVIEW_WIDTH,
          },
          ...reviewSecondary,
        ] satisfies DockablePanelSpec[]}
        maximizedId={maximized ? 'review' : undefined}
        activatePanel={resultCommentRequest > 0 ? { id: 'result', key: resultCommentRequest } : undefined}
      />

      {copyToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-md bg-foreground px-3 py-1 text-xs text-background shadow-lg"
        >
          {copyToast}
        </div>
      )}
      {openFilterCol && filterAnchorRect ? (
        <ColumnFilterDropdown
          anchorRect={filterAnchorRect}
          allValues={columnUniqueValues[openFilterCol] ?? []}
          activeValues={columnFilters[openFilterCol]}
          onToggle={(value) => toggleFilter(openFilterCol, value)}
          onClearAll={() => clearColumnFilter(openFilterCol)}
          restoreFocusRef={filterButtonRef}
          onUncheckAll={() => uncheckAllColumnFilter(openFilterCol)}
          onClose={() => {
            setOpenFilterCol(null);
            setFilterAnchorRect(null);
          }}
        />
      ) : null}
      {columnMenuRect ? (
        <ColumnVisibilityMenu
          anchorRect={columnMenuRect}
          columns={PR_SEARCH_KEYS.map((key) => ({ key, label: PR_SEARCH_COLUMN_LABELS[key] }))}
          visibleColumns={visibleColumns}
          requiredColumns={PR_SEARCH_REQUIRED_COLUMNS}
          onToggle={toggleColumn}
          onMove={moveColumn}
          onReset={resetColumns}
          onClose={() => setColumnMenuRect(null)}
        />
      ) : null}
    </div>
  );
}
