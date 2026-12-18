import { useState } from 'react';
import { commandErrorMessage } from '@/lib/azdoCommands';
import { isEditableTarget, focusPrimaryPreview, markdownLink, hasTextSelectionWithin } from '@/lib/utils';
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
import { openExternalUrl } from '@/lib/openExternal';
import { copyRowsAsLinks, copyRowsAsTable } from '@/lib/clipboardTable';
import { prLinkTarget, reviewCopyColumns } from './prCopyColumns';
import { toggleTriageArchived } from '@/lib/triage';
import { usePrReviewPanels } from './usePrReviewPanels';
import { myReviewsAgentList } from './prAgentList';
import { focusLinkedWorkItems, LINKED_WORK_ITEMS_PANEL_ID, LinkedWorkItemsToggle } from './LinkedWorkItemsPanel';
import { ReviewSectionHeader } from './ReviewSectionHeader';
import { MemoReviewPrRow } from './MemoReviewPrRow';
import { ReviewFilterBar } from './ReviewFilterBar';
import { ReviewStatusBar } from './ReviewStatusBar';
import { OverlapPopup } from './OverlapPopup';
import { isFromSidePanel, reviewTriageKey, reviewTriageSnapshot } from './myReviewsHelpers';
import {
  DEFAULT_REVIEW_PREVIEW_WIDTH,
  isFilterableColumn,
  MAX_REVIEW_PREVIEW_WIDTH,
  MIN_REVIEW_PREVIEW_WIDTH,
  PR_GRID_KEYS,
  PR_GRID_REQUIRED_COLUMNS,
  REVIEW_PREVIEW_WIDTH_STORAGE_KEY,
  sortLabels,
} from './myReviewsTypes';
import { useMyReviewsGrid } from './useMyReviewsGrid';
import { useBulkReviewRequest } from './useBulkReviewRequest';
import type { MyReviewsGridProps, ReviewSection } from './myReviewsTypes';

// Re-export for callers that imported from this path.
export { reviewAgeDays } from './myReviewsHelpers';
export type { MyReviewsSelectRequest } from './myReviewsTypes';

const LINKED_COLLAPSED_STORAGE_KEY = 'azdodeck:myReviews:linkedWorkItemsCollapsed';

export function MyReviewsGrid({
  selectRequest,
  onSelectRequestHandled,
}: MyReviewsGridProps) {
  const g = useMyReviewsGrid({ selectRequest, onSelectRequestHandled });
  const columnDrag = useColumnDrag(g.reorderColumn);
  const bulkReview = useBulkReviewRequest(g.selectedPrs);
  // `key` is bumped on every request so re-activating the same tab still fires.
  const [activateRequest, setActivateRequest] = useState<{ id: string; key: number } | undefined>();
  // The linked Work Items dock starts folded to its tab strip so the review
  // list gets the height; `t` (or the strip's toggle) unfolds it.
  const [linkedCollapsed, setLinkedCollapsedState] = useState(() =>
    readStoredJson(LINKED_COLLAPSED_STORAGE_KEY, (raw) => raw === true, true),
  );
  function setLinkedCollapsed(collapsed: boolean) {
    setLinkedCollapsedState(collapsed);
    writeStoredJson(LINKED_COLLAPSED_STORAGE_KEY, collapsed);
  }
  function openLinkedWorkItems() {
    if (!g.selectedPr) return;
    setLinkedCollapsed(false);
    setActivateRequest((prev) => ({ id: LINKED_WORK_ITEMS_PANEL_ID, key: (prev?.key ?? 0) + 1 }));
    window.setTimeout(focusLinkedWorkItems, 50);
  }
  // Bumped by R: brings the Result tab forward and enters comment mode.
  const [resultCommentRequest, setResultCommentRequest] = useState(0);
  function openResultCommentMode() {
    if (!g.selectedPr) return;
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

  function handleKeyDown(e: React.KeyboardEvent) {
    if (isFromSidePanel(e.target)) return;
    const editable = isEditableTarget(e.target);
    if (e.key === 'Escape' && !editable && !g.openFilterCol && (g.showDone || g.showSnoozed)) {
      e.preventDefault();
      g.leaveStateView();
      return;
    }
    const buttonTarget = (e.target instanceof HTMLElement ? e.target : null)?.closest('button');

    // The snoozed panel replaces the inbox grid, but this handler still sits on
    // the shared container. Without this guard the shortcuts below would act on
    // `sortedPrs` — voting on or archiving a PR the user cannot see.
    if (g.showSnoozed) return;

    if (editable) {
      if (e.key === 'Escape') {
        e.preventDefault();
        g.setTextFilter('');
        (e.target as HTMLElement).blur();
      } else if (e.key === 'ArrowDown' && !(e.target instanceof HTMLSelectElement) && g.visibleSortedIndexes.length > 0) {
        e.preventDefault();
        const position = g.visibleSortedIndexes.indexOf(g.selectedIndex);
        g.selectVisiblePosition(position < 0 ? 0 : position);
      }
      return;
    }

    if (buttonTarget && (e.key === 'Enter' || e.key === ' ')) return;

    // Escape drops the row multi-selection first — it is the most recent thing
    // the user built up. Handled before the filter/vote shortcuts below so a
    // multi-selection never survives an Escape.
    if (e.key === 'Escape' && !g.openFilterCol && g.selectedKeys.size > 0) {
      e.preventDefault();
      g.clearMultiSelection();
      return;
    }

    if (e.ctrlKey || e.metaKey || e.altKey) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === 'Enter') {
        e.preventDefault();
        const pr = g.sortedPrs[g.selectedIndex];
        if (pr?.webUrl) openExternalUrl(pr.webUrl);
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'c' || e.key === 'C') && !hasTextSelectionWithin(e.target)) {
        // Copies the whole shift-selection as a table; `c` alone stays the
        // single-row URL copy.
        e.preventDefault();
        if (e.shiftKey) void copyRowsAsLinks(g.selectedPrs, prLinkTarget, g.setCopyToast, 1500);
        else void copyRowsAsTable(g.selectedPrs, reviewCopyColumns(g.visibleColumns), g.setCopyToast, 1500);
      }
      return;
    }

    if (e.key === '/') {
      e.preventDefault();
      filterBar.onOpen();
      return;
    }
    if (e.key === 'd' || e.key === 'D') {
      e.preventDefault();
      g.setShowDrafts((v) => !v);
      return;
    }
    if (e.key === 'b' || e.key === 'B') { e.preventDefault(); g.setGroupBy((v) => (v === 'status' ? 'repository' : 'status')); return; }
    if (e.key === '\\') { e.preventDefault(); g.setMaximized((v) => !v); return; }
    if (e.key === 'o' || e.key === 'O') {
      e.preventDefault();
      const pr = g.sortedPrs[g.selectedIndex];
      if (pr?.webUrl) openExternalUrl(pr.webUrl);
      return;
    }
    if (e.key === 't' || e.key === 'T') {
      e.preventDefault();
      openLinkedWorkItems();
      return;
    }
    if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      openResultCommentMode();
      return;
    }
    if (e.key === 'e' || e.key === 'E') {
      e.preventDefault();
      const pr = g.sortedPrs[g.selectedIndex];
      if (pr) {
        toggleTriageArchived(g.triageScope, reviewTriageKey(pr), reviewTriageSnapshot(pr));
        g.setTriageVersion((v) => v + 1);
      }
      return;
    }
    if (e.key === 'z' || e.key === 'Z') {
      e.preventDefault();
      const pr = g.sortedPrs[g.selectedIndex];
      if (pr) {
        g.snoozeTargetRef.current = [...g.selectedPrs];
        // rowRefs keeps entries for rows that have since unmounted (the array
        // is indexed absolutely and never shortened), and a detached node
        // measures as an all-zero rect that would pin the menu to the corner.
        const rowEl = g.rowRefs.current[g.selectedIndex];
        const anchorEl = rowEl?.isConnected ? rowEl : g.containerRef.current;
        g.setSnoozeAnchorRect(anchorEl?.getBoundingClientRect() ?? null);
      }
      return;
    }
    if (e.key === 'c' || e.key === 'C') {
      e.preventDefault();
      const pr = g.sortedPrs[g.selectedIndex];
      if (pr?.webUrl) {
        void navigator.clipboard.writeText(pr.webUrl).then(
          () => { g.setCopyToast('URL copied'); setTimeout(() => g.setCopyToast(null), 1500); },
          () => { g.setCopyToast('Copy failed'); setTimeout(() => g.setCopyToast(null), 1500); },
        );
      }
      return;
    }
    if (e.key === 'l' || e.key === 'L') {
      e.preventDefault();
      const pr = g.sortedPrs[g.selectedIndex];
      if (pr?.webUrl) {
        void navigator.clipboard
          .writeText(markdownLink(`!${pr.pullRequestId} ${pr.title}`, pr.webUrl))
          .then(
            () => { g.setCopyToast('Markdown link copied'); setTimeout(() => g.setCopyToast(null), 1500); },
            () => { g.setCopyToast('Copy failed'); setTimeout(() => g.setCopyToast(null), 1500); },
          );
      }
      return;
    }
    if (e.key === 'i' || e.key === 'I') { e.preventDefault(); bulkReview.request(); return; }
    if (e.key === 'a' || e.key === 'A') { e.preventDefault(); g.voteSelected(10, 'Approve'); return; }
    if (e.key === 's' || e.key === 'S') { e.preventDefault(); g.voteSelected(5, 'Suggestions'); return; }
    if (e.key === 'w' || e.key === 'W') { e.preventDefault(); g.voteSelected(-5, 'Wait'); return; }
    if (e.key === 'x' || e.key === 'X') { e.preventDefault(); g.voteSelected(-10, 'Reject'); return; }
    if (e.key === '0') { e.preventDefault(); g.voteSelected(0, 'No vote'); return; }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (g.openFilterCol) { g.setOpenFilterCol(null); g.setFilterAnchorRect(null); return; }
      g.clearAllFilters();
      return;
    }
    if (g.visibleSortedIndexes.length === 0) return;
    if (e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const position = g.visibleSortedIndexes.indexOf(g.selectedIndex);
      const base = position < 0 ? 0 : position;
      const nextPosition = Math.max(
        0,
        Math.min(base + (e.key === 'ArrowDown' ? 1 : -1), g.visibleSortedIndexes.length - 1),
      );
      const targetIndex = g.visibleSortedIndexes[nextPosition];
      const anchorKey =
        g.selectionAnchor ??
        reviewTriageKey(g.sortedPrs[g.selectedIndex] ?? g.sortedPrs[targetIndex]);
      g.setSelectedIndex(targetIndex);
      g.scrollPrIntoView(targetIndex);
      window.setTimeout(() => g.focusRow(targetIndex), 0);
      g.extendSelectionToIndex(targetIndex, anchorKey);
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'J') {
      e.preventDefault(); g.clearMultiSelection(); g.moveSelectionBy(1);
    } else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') {
      e.preventDefault(); g.clearMultiSelection(); g.moveSelectionBy(-1);
    } else if (e.key === 'Home') {
      e.preventDefault(); g.clearMultiSelection(); g.selectVisiblePosition(0);
    } else if (e.key === 'End') {
      e.preventDefault(); g.clearMultiSelection(); g.selectVisiblePosition(g.visibleSortedIndexes.length - 1);
    } else if (e.key === 'PageDown') {
      e.preventDefault(); g.clearMultiSelection(); g.moveSelectionBy(10);
    } else if (e.key === 'PageUp') {
      e.preventDefault(); g.clearMultiSelection(); g.moveSelectionBy(-10);
    } else if (e.key === 'Enter' || e.key === 'ArrowRight') {
      e.preventDefault(); focusPrimaryPreview();
    }
  }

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
        storageKey={`${REVIEW_PREVIEW_WIDTH_STORAGE_KEY}:dockview:v2`}
        panels={[
          {
            id: 'grid',
            title: 'Reviews',
            minWidth: 480,
            headerActions: (
              <ReviewFilterBar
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
          {g.showSnoozed ? (
            <SnoozedItemsPanel
              organizationId={g.organizationId}
              itemType="pull_request"
              onUnsnoozed={() => g.queryClient.invalidateQueries({ queryKey: ['myReviews'] })}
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
                ) : g.query.isError ? (
                  <ErrorState message={commandErrorMessage(g.query.error)} onRetry={() => void g.query.refetch()} />
                ) : g.sortedPrs.length === 0 ? (
                  <div className="flex min-h-24 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
                    <span>{g.allPrs.length === 0 ? 'No pull requests assigned to you.' : 'No results match the current filter.'}</span>
                    {g.isFiltered ? (
                      <button type="button" onClick={g.clearAllFilters} className="rounded border border-border px-2 py-0.5 text-xs hover:bg-secondary">
                        Clear filters
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <div role="grid" aria-label="My review pull requests" data-primary-grid="true" tabIndex={-1} style={{ minHeight: g.virtualTotalHeight }}>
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
                            section={g.groupBy === 'status' ? (row.key as ReviewSection) : undefined}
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
                          selected={row.prIndex === g.selectedIndex}
                          inMultiSelection={g.selectedKeys.has(reviewTriageKey(row.pr))}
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
            visiblePrs={g.visiblePrs}
            noVoteCount={g.noVoteCount}
            returnedKeys={g.returnedKeys}
            isMultiSelect={g.isMultiSelect}
            changesLoading={g.changesLoading}
            selectedPrs={g.selectedPrs}
            overlap={g.overlap}
            overlapPopupOpen={g.overlapPopupOpen}
            overlapButtonRef={g.overlapButtonRef}
            singleFileCount={g.singleFileCount}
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
                  headerActions: (
                    <LinkedWorkItemsToggle
                      pr={g.selectedPr}
                      collapsed={linkedCollapsed}
                      onToggle={() => (linkedCollapsed ? openLinkedWorkItems() : setLinkedCollapsed(true))}
                    />
                  ),
                }
              : panel,
          ),
        ] satisfies DockablePanelSpec[]}
        collapsedIds={linkedCollapsed ? [LINKED_WORK_ITEMS_PANEL_ID] : undefined}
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
          columns={PR_GRID_KEYS.map((key) => ({ key, label: sortLabels[key] }))}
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
