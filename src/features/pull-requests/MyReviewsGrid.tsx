import { prGridKeyboard } from './prGridKeyboard';
import { reviewTriageKey } from './myReviewsHelpers';
import { useEffect, useRef, useState } from 'react';
import { commandErrorMessage } from '@/lib/azdoCommands';
import { readStoredJson, writeStoredJson } from '@/lib/storage';
import { SnoozeMenu } from '@/components/SnoozeMenu';
import { useDockFilter } from '@/components/DockFilterBar';
import { SnoozedItemsPanel } from '@/components/SnoozedItemsPanel';
import { ColumnResizeHandle } from '@/components/ResizeHandle';
import { DockableWorkspace, type DockablePanelSpec } from '@/components/DockableWorkspace';
import { ColumnVisibilityMenu } from '@/components/ColumnVisibilityMenu';
import { ColumnFilterDropdown } from '@/components/ColumnFilterDropdown';
import { SortHeaderButton } from '@/components/SortHeaderButton';
import { useColumnDrag } from '@/lib/columnDrag';
import { LoadingState, ErrorState } from '@/components/StateDisplay';
import { usePrReviewPanels } from './usePrReviewPanels';
import { useEmptyPaneFold } from './useEmptyPaneFold';
import { myReviewsAgentList } from './prAgentList';
import { focusLinkedWorkItems, LINKED_WORK_ITEMS_PANEL_ID, LinkedWorkItemsToggle } from './LinkedWorkItemsPanel';
import { ReviewSectionHeader } from './ReviewSectionHeader';
import { MemoReviewPrRow } from './MemoReviewPrRow';
import { ReviewFilterBar } from './ReviewFilterBar';
import { ReviewStatusBar } from './ReviewStatusBar';
import { OverlapPopup } from './OverlapPopup';
import {
  DEFAULT_REVIEW_PREVIEW_WIDTH,
  isFilterableColumn,
  MAX_REVIEW_PREVIEW_WIDTH,
  MIN_REVIEW_PREVIEW_WIDTH,

  PR_GRID_REQUIRED_COLUMNS,
  REVIEW_PREVIEW_WIDTH_STORAGE_KEY,
  sortLabels,
} from './myReviewsTypes';
import { useMyReviewsGrid } from './useMyReviewsGrid';
import { useBulkReviewRequest } from './useBulkReviewRequest';
import type { MyReviewsGridProps, GridSection } from './myReviewsTypes';

// Re-export for callers that imported from this path.
export { reviewAgeDays } from './myReviewsHelpers';
export type { MyReviewsSelectRequest } from './myReviewsTypes';

const LINKED_COLLAPSED_STORAGE_KEY = 'azdodeck:myReviews:linkedWorkItemsCollapsed';

export function MyReviewsGrid({
  authored = false,
  selectRequest,
  onSelectRequestHandled,
}: MyReviewsGridProps) {
  const g = useMyReviewsGrid({ authored, selectRequest, onSelectRequestHandled });
  const linkedKey = authored ? 'azdodeck:myPullRequests:linkedWorkItemsCollapsed' : LINKED_COLLAPSED_STORAGE_KEY;
  const columnDrag = useColumnDrag(g.reorderColumn);
  const bulkReview = useBulkReviewRequest(g.selectedPrs);
  // `key` is bumped on every request so re-activating the same tab still fires.
  const [activateRequest, setActivateRequest] = useState<{ id: string; key: number } | undefined>();
  // The linked Work Items dock starts folded to its tab strip so the review
  // list gets the height; `t` (or the strip's toggle) unfolds it.
  const [linkedCollapsed, setLinkedCollapsedState] = useState(() =>
    readStoredJson(linkedKey, (raw) => raw === true, true),
  );
  function setLinkedCollapsed(collapsed: boolean) {
    setLinkedCollapsedState(collapsed);
    writeStoredJson(linkedKey, collapsed);
  }
  const pendingLinkedFocus = useRef<string | null>(null);
  const currentPrKey = g.selectedPr ? reviewTriageKey(g.selectedPr) : null;
  // Folded, the dock neither draws nor reads the work items of the PRs passed;
  // the one it was folded on stays, with whatever was being written there.
  const [linkedShownFor, setLinkedShownFor] = useState<string | null>(null);
  if (!linkedCollapsed && linkedShownFor !== currentPrKey) setLinkedShownFor(currentPrKey);
  const linkedHidden = linkedCollapsed && linkedShownFor !== currentPrKey;
  useEffect(() => {
    if (linkedCollapsed || activateRequest?.id !== LINKED_WORK_ITEMS_PANEL_ID ||
        pendingLinkedFocus.current !== currentPrKey || !currentPrKey) {
      pendingLinkedFocus.current = null;
      return;
    }
    // The dock and the linked records can finish loading in either order.
    // A newer navigation must never hand focus back to this request.
    let frame: number;
    function cancel() {
      pendingLinkedFocus.current = null;
      cleanup();
    }
    function cleanup() {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', cancel, true);
      window.removeEventListener('pointerdown', cancel, true);
      window.clearTimeout(timeout);
    }
    function tryFocus() {
      if (focusLinkedWorkItems()) cancel();
      else frame = requestAnimationFrame(tryFocus);
    }
    const timeout = window.setTimeout(cancel, 3000);
    window.addEventListener('keydown', cancel, true);
    window.addEventListener('pointerdown', cancel, true);
    frame = requestAnimationFrame(tryFocus);
    return cleanup;
  }, [activateRequest, currentPrKey, linkedCollapsed]);

  const fold = useEmptyPaneFold(g.selectedPr, currentPrKey);
  const [emptyFolded, setEmptyFolded] = useState<string[]>([]);
  const linkedShut = linkedCollapsed || emptyFolded.includes(LINKED_WORK_ITEMS_PANEL_ID);
  function openLinkedWorkItems() {
    if (!g.selectedPr) return;
    fold.open('linked');
    pendingLinkedFocus.current = currentPrKey;
    setLinkedCollapsed(false);
    setActivateRequest((prev) => ({ id: LINKED_WORK_ITEMS_PANEL_ID, key: (prev?.key ?? 0) + 1 }));
  }
  // Bumped by R: brings the Result tab forward and enters comment mode.
  const [resultCommentRequest, setResultCommentRequest] = useState(0);
  function openResultCommentMode() {
    if (!g.selectedPr) return;
    fold.open('result');
    setResultCommentRequest((v) => v + 1);
    setActivateRequest((prev) => ({ id: 'result', key: (prev?.key ?? 0) + 1 }));
  }
  const filterBar = useDockFilter(g.filterInputRef, () => g.focusRow(g.selectedIndex));
  const { anchor: reviewAnchor, secondary: reviewSecondary } = usePrReviewPanels({
    selectedPr: g.selectedPr,
    maximized: g.maximized,
    onToggleMaximize: () => g.setMaximized((v) => !v),
    onOpenLinkedWorkItems: openLinkedWorkItems,
    resultCommentRequest,
    agentList: myReviewsAgentList(g),
  });

  const handleKeyDown = prGridKeyboard(g, filterBar, bulkReview, openLinkedWorkItems, openResultCommentMode);

  return (
    <div
      ref={g.containerRef}
      className="flex min-h-0 flex-1 flex-col gap-2 outline-none"
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      onFocusCapture={g.handleGridFocusCapture}
      onBlurCapture={g.handleGridBlurCapture}
    >
      {g.copyToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 rounded-md bg-foreground px-3 py-2 text-sm text-background shadow-lg"
        >
          {g.copyToast}
        </div>
      )}
      <DockableWorkspace
        storageKey={authored ? "azdodeck:layout:myPullRequestsPreview:dockview:v1" : `${REVIEW_PREVIEW_WIDTH_STORAGE_KEY}:dockview:v2`}
        panels={[
          {
            id: 'grid',
            title: authored ? 'Pull requests' : 'Reviews',
            minWidth: 480,
            headerActions: (
              <ReviewFilterBar
                authored={authored}
                stateView={g.showDone || g.showSnoozed ? { label: g.showSnoozed ? 'Snoozed' : 'Done', onClear: g.leaveStateView } : undefined}
                textFilter={g.textFilter}
                onTextFilterChange={(v) => { g.setTextFilter(v); }}
                filterInputRef={g.filterInputRef}
                showDrafts={g.showDrafts}
                onShowDraftsChange={(checked) => { g.setShowDrafts(checked); }}
                groupBy={g.groupBy}
                onGroupByChange={g.setGroupBy}
                draftCount={g.allPrs.filter((pr) => pr.isDraft).length}
                filterSuggestionPool={g.filterSuggestionPool}
                open={filterBar.open}
                onOpen={filterBar.onOpen}
                onClose={filterBar.onClose}
              />
            ),
            content: (
        <div data-grid-focus-fallback="true" tabIndex={-1} className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-card">
          {!!g.warnings?.length && (
            <p role="status" className="shrink-0 px-2 py-1 text-xs text-warning">
              Could not fetch {g.warnings.length} project(s): {g.warnings.join(", ")}.
            </p>
          )}
          {g.query.isRefetchError && (
            <p role="status" className="shrink-0 px-2 py-1 text-xs text-destructive">
              Could not refresh the list: {commandErrorMessage(g.query.error)}
            </p>
          )}
          {g.showSnoozed ? (
            <SnoozedItemsPanel
              organizationId={g.organizationId}
              itemType="pull_request"
              onUnsnoozed={() => {
                void g.queryClient.invalidateQueries({ queryKey: ['myReviews'] });
                void g.queryClient.invalidateQueries({ queryKey: ['myCreatedPullRequests'] });
              }}
            />
          ) : (
            <div ref={g.scrollerRef} className="min-h-0 flex-1 overflow-y-auto overflow-x-auto [overflow-anchor:none]">
              <div ref={g.gridRef} style={{ minWidth: g.gridMinWidth }}>
                <div
                  role="row"
                  className="sticky top-0 z-10 grid items-center gap-2 border-b border-border bg-muted px-2 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                  style={{ gridTemplateColumns: g.COLS }}
                >
                  {g.shownColumns.map((col, i) => {
                    const isLast = i === g.shownColumns.length - 1;
                    return (
                      <SortHeaderButton
                        key={col}
                        column={col}
                        label={sortLabels[col]}
                        sort={g.sort}
                        onSort={g.applySort}
                        filterActive={isFilterableColumn(col) && g.columnFilters[col] !== undefined}
                        onFilterOpen={isFilterableColumn(col) ? (el) => g.openFilter(col, el) : undefined}
                        dragProps={columnDrag(col)}
                        resizeHandle={isLast ? undefined : <ColumnResizeHandle {...g.columnResizeProps(col)} />}
                      />
                    );
                  })}
                </div>
                {g.query.isLoading ? (
                  <LoadingState />
                ) : g.query.isLoadingError ? (
                  <ErrorState message={commandErrorMessage(g.query.error)} onRetry={() => void g.query.refetch()} />
                ) : g.sortedPrs.length === 0 ? (
                  <div className="flex min-h-24 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
                    <span>{g.allPrs.length === 0 ? (authored ? 'You have no active pull requests in this organization.' : 'No pull requests assigned to you.') : 'No results match the current filter.'}</span>
                    {g.isFiltered ? (
                      <button type="button" onClick={g.clearAllFilters} className="rounded border border-border px-2 py-0.5 text-xs hover:bg-secondary">
                        Clear filters
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <div role="grid" aria-label={authored ? 'My pull requests' : 'My review pull requests'} data-primary-grid="true" tabIndex={-1} style={{ minHeight: g.virtualTotalHeight }}>
                    {g.virtualTopPadding > 0 ? <div style={{ height: g.virtualTopPadding }} /> : null}
                    {g.virtualRows.map((row) => {
                      if (row.kind === 'header') {
                        const collapsed = g.collapsedGroups.has(row.key);
                        return (
                          <ReviewSectionHeader
                            key={`header:${row.key}`}
                            label={row.label}
                            count={row.count}
                            collapsed={collapsed}
                            preview={row.preview}
                            section={g.groupBy === 'status' ? (row.key as GridSection) : undefined}
                            onToggle={() => g.toggleSection(row.key)}
                            {...g.groupReorderProps(row.key)}
                          />
                        );
                      }
                      return (
                        <MemoReviewPrRow
                          key={`${row.pr.organizationId}-${row.pr.repositoryId}-${row.pr.pullRequestId}`}
                          prIndex={row.prIndex}
                          columnTemplate={g.COLS}
                          pr={row.pr}
                          focused={row.prIndex === g.selectedIndex}
                          selected={g.selectedKeys.size ? g.selectedKeys.has(reviewTriageKey(row.pr)) : row.prIndex === g.selectedIndex}
                          returned={g.returnedKeys.has(reviewTriageKey(row.pr))}
                          updated={g.updatedKeys.has(reviewTriageKey(row.pr))}
                          visibleColumns={g.shownColumns}
                          staleThresholdDays={g.staleThresholdDays}
                          rowRefs={g.rowRefs}
                          setSelectedIndex={g.setSelectedIndex}
                          extendSelectionToIndex={g.extendSelectionToIndex}
                          toggleSelectionAt={g.toggleSelectionAt}
                          clearMultiSelection={g.clearMultiSelection}
                        />
                      );
                    })}
                    {g.virtualBottomPadding > 0 ? <div style={{ height: g.virtualBottomPadding }} /> : null}
                  </div>
                )}
              </div>
            </div>
          )}
          <ReviewStatusBar
            authored={authored}
            totalCount={g.allPrs.length}
            visiblePrs={g.visiblePrs}
            noVoteCount={g.noVoteCount}
            returnedKeys={g.returnedKeys}
            isMultiSelect={g.isMultiSelect}
            changesLoading={g.changesLoading}
            selectedPrs={g.selectedPrs}
            overlap={g.overlap}
            overlapPopupOpen={g.overlapPopupOpen}
            overlapButtonRef={g.overlapButtonRef}
            showDone={g.showDone}
            archivedKeys={g.archivedKeys}
            showSnoozed={g.showSnoozed}
            snoozedCount={g.snoozedCount}
            activeFilterCount={g.activeFilterCount}
            sortedPrsCount={g.sortedPrs.length}
            onToggleOverlapPopup={() => g.setOverlapPopupOpen((v) => !v)}
            onToggleShowDone={() => { g.setShowDone((v) => !v); }}
            onToggleShowSnoozed={() => g.setShowSnoozed((v) => !v)}
            onClearAllFilters={g.clearAllFilters}
            fitWidths={{ auto: g.autoColumnWidths, onFit: g.resetColumnWidths }}
            onOpenColumnMenu={(rect) => g.setColumnMenuRect(rect)}
            onSnoozeSelected={(rect) => {
              g.snoozeTargetRef.current = [...g.selectedPrs];
              g.setSnoozeAnchorRect(rect);
            }}
          />
        </div>
            ),
          },
          {
            ...reviewAnchor,
            position: { relativeTo: 'grid', direction: 'right' },
            initialWidth: DEFAULT_REVIEW_PREVIEW_WIDTH,
            minWidth: MIN_REVIEW_PREVIEW_WIDTH,
            maxWidth: MAX_REVIEW_PREVIEW_WIDTH,
          },
          ...reviewSecondary.map((panel) =>
            panel.id === LINKED_WORK_ITEMS_PANEL_ID
              ? {
                  ...panel,
                  // The folded dock shows its tab strip only: loading and drawing the
                  // work items behind it would be paid on every row passed.
                  // Not null: a panel without content cannot be moved.
                  content: linkedHidden ? <div className="h-full bg-card" /> : panel.content,
                  headerActions: (
                    <LinkedWorkItemsToggle
                      pr={g.selectedPr}
                      collapsed={linkedShut}
                      onToggle={() => (linkedShut ? openLinkedWorkItems() : setLinkedCollapsed(true))}
                      onEmptyChange={fold.onLinkedEmptyChange}
                    />
                  ),
                }
              : panel.id === 'result'
                ? {
                    ...panel,
                    // Folded, its controls must not stay in the tab order.
                    content: <div className="h-full" inert={emptyFolded.includes('result')}>{panel.content}</div>,
                    headerActions: !emptyFolded.includes('result') ? panel.headerActions : (
                      <button type="button" onClick={() => { fold.open('result'); g.focusRow(g.selectedIndex); if (!g.rowRefs.current[g.selectedIndex]) g.containerRef.current?.focus(); }} title="Show the Result pane (r)" className="h-4 rounded px-1 text-2xs text-muted-foreground hover:bg-secondary hover:text-foreground focus:outline-none focus:ring-1 focus:ring-ring">
                        Show
                      </button>
                    ),
                  }
                : panel,
          ),
        ] satisfies DockablePanelSpec[]}
        collapsedIds={linkedCollapsed ? [LINKED_WORK_ITEMS_PANEL_ID] : undefined}
        emptyIds={[...(fold.foldResult ? ['result'] : []), ...(fold.foldLinked ? [LINKED_WORK_ITEMS_PANEL_ID] : [])]}
        onEmptyFolded={setEmptyFolded}
        maximizedId={g.maximized ? 'review' : undefined}
        activatePanel={activateRequest}
      />
      {g.openFilterCol && g.filterAnchorRect ? (
        <ColumnFilterDropdown
          anchorRect={g.filterAnchorRect}
          allValues={g.columnUniqueValues[g.openFilterCol] ?? []}
          activeValues={g.columnFilters[g.openFilterCol]}
          onToggle={(value) => g.toggleFilter(g.openFilterCol!, value)}
          onClearAll={() => g.clearColumnFilter(g.openFilterCol!)}
          restoreFocusRef={g.filterButtonRef}
          fallbackFocusRef={g.containerRef}
          onUncheckAll={() => g.uncheckAllColumnFilter(g.openFilterCol!)}
          onClose={() => { g.setOpenFilterCol(null); g.setFilterAnchorRect(null); }}
        />
      ) : null}
      {g.columnMenuRect ? (
        <ColumnVisibilityMenu
          anchorRect={g.columnMenuRect}
          columns={g.keys.map((key) => ({ key, label: sortLabels[key] }))}
          visibleColumns={g.visibleColumns}
          requiredColumns={PR_GRID_REQUIRED_COLUMNS}
          onToggle={g.toggleColumn}
          onMove={g.moveColumn}
          onReset={g.resetColumns}
          onClose={() => g.setColumnMenuRect(null)}
        />
      ) : null}
      {g.snoozeAnchorRect ? (
        <SnoozeMenu
          anchorRect={g.snoozeAnchorRect}
          onSnooze={g.applySnooze}
          onClose={() => g.setSnoozeAnchorRect(null)}
        />
      ) : null}
      {bulkReview.dialog}
      {g.overlapPopupOpen && g.overlap.fileCount > 0 ? (
        <OverlapPopup
          anchorEl={g.overlapButtonRef.current}
          overlaps={g.overlap.overlaps}
          prKeyToLabel={g.prKeyToLabel}
          onClose={() => { g.setOverlapPopupOpen(false); g.overlapButtonRef.current?.focus(); }}
        />
      ) : null}
    </div>
  );
}
