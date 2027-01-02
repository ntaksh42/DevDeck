import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { commandErrorMessage, type WorkItemSummary } from '@/lib/azdoCommands';
import { focusPrimaryGrid, isEditableTarget } from '@/lib/utils';
import { ListStateChip } from '@/components/ListStatusBar';
import { CreateWorkItemDialog, type CreateWorkItemDraft } from './CreateWorkItemDialog';
import { SnoozeMenu } from '@/components/SnoozeMenu';
import { SnoozedItemsPanel } from '@/components/SnoozedItemsPanel';
import { DockableWorkspace, type DockablePanelSpec } from '@/components/DockableWorkspace';
import { ColumnVisibilityMenu } from '@/components/ColumnVisibilityMenu';
import { useColumnDrag } from '@/lib/columnDrag';
import { PreviewEmptyState } from '@/components/StateDisplay';
import { PreviewToolbarSlotProvider, usePreviewToolbarSlot } from '@/components/PreviewToolbarSlot';
import { MemoWorkItemPreviewPanel } from './MemoWorkItemPreviewPanel';
import type { WorkItemDuplicateDraft } from './workItemChanges';
import { WorkItemResultSection } from './WorkItemResultSection';
import { storeCustomPreviewFields, type CustomPreviewField } from './previewFieldsStorage';
import { invalidateWorkItemSnoozeCaches } from './queryKeys';
import {
  DEFAULT_WORK_ITEM_PREVIEW_WIDTH,
  MAX_WORK_ITEM_PREVIEW_WIDTH,
  WORK_ITEM_PREVIEW_WIDTH_STORAGE_KEY,
  WI_GRID_KEYS,
  WI_GRID_REQUIRED_COLUMNS,
  wiSortLabels,
  type WiSortState,
} from './workItemsGridHelpers';
import { BulkActionBar, BulkFailurePanel } from './BulkActionBar';
import { useWorkItemInvestigation } from './useWorkItemInvestigation';
import { InvestigateSplitButton } from './InvestigateSplitButton';
import { WiGridHeader } from './WiGridHeader';
import { useExtraColumnLabel } from './useWorkItemFields';
import { WiGridBody } from './WiGridBody';
import { WiGridStatusBar } from './WiGridStatusBar';
import { ColumnFilterDropdown } from '@/components/ColumnFilterDropdown';
import { WiColumnMenuSections } from './WiColumnMenuSections';
import { useWiGridState } from './useWiGridState';
import { useWiGridLogic } from './useWiGridLogic';
import { useWaitingNotesTitle } from '@/components/agent-notes/useAgentNoteSummaries';
import { usePublishAgentListScope } from '@/components/agent/agentListScope';
import { usePublishAgentSubject } from '@/components/agent/agentSubject';
import { wiAgentList, wiFilterNotes, type WiAgentListInfo } from './wiAgentList';
import { useDropOverridesOnRefetch } from './useDropOverridesOnRefetch';
// Re-export so existing importers (e.g. bulkSelectionSummary.test.ts) keep working.
export { summarizeBy } from './BulkActionBar';
// Stable empty array for the `extraColumns` default: a fresh `[]` on every
// render would flow down into the memoized MemoWiRow and defeat its memo.
const EMPTY_EXTRA_COLUMNS: string[] = [];
export function WorkItemsGrid({
  results,
  loading,
  searched,
  autoFocus = false,
  emptyMessage,
  emptyContent,
  dataUpdatedAt,
  isFetching = false,
  activeExternalFilterCount = 0,
  extraColumns = EMPTY_EXTRA_COLUMNS,
  fieldColumnsSource,
  onExtraColumnsChange,
  initialSort,
  onClearExternalFilters,
  onSortChange,
  previewVisible = true,
  storageKeyScope, triageScope,
  snoozeOrganizationId,
  filterBar, agentList, filterResetKey, investigateAllAction,
}: {
  agentList?: WiAgentListInfo;
  investigateAllAction?: { label: string; onRun: () => void; pending?: boolean };
  results: WorkItemSummary[];
  loading: boolean;
  searched: boolean;
  autoFocus?: boolean;
  emptyMessage?: string;
  /** Replaces the default "Run a search" empty state before the first search. */
  emptyContent?: ReactNode;
  dataUpdatedAt?: number;
  isFetching?: boolean;
  activeExternalFilterCount?: number;
  extraColumns?: string[];
  /** Organization whose fields the Columns menu offers as extra columns. */
  fieldColumnsSource?: { organizationId: string };
  /** When set, the Columns menu can add/remove extra field columns. */
  onExtraColumnsChange?: (columns: string[]) => void;
  initialSort?: WiSortState;
  onClearExternalFilters?: () => void;
  onSortChange?: (sort: WiSortState) => void;
  previewVisible?: boolean;
  storageKeyScope?: string;
  triageScope?: string;
  snoozeOrganizationId?: string;
  /** Rendered in the grid's dock tab strip (see `WorkItemFilterBar`). */
  filterBar?: ReactNode;
  filterResetKey?: number;
}) {
  const state = useWiGridState({
    storageKeyScope,
    initialSort,
    extraColumns,
    onSortChange,
    snoozeOrganizationId, ownItems: !!triageScope,
  });
  const columnDrag = useColumnDrag(state.reorderColumn);
  useEffect(() => {
    if (filterResetKey === undefined) return;
    state.setColumnFilters({});
    state.setStaleOnly(false);
    state.setItemOverrides(new Map());
  }, [filterResetKey]);
  const extraColumnLabel = useExtraColumnLabel(fieldColumnsSource?.organizationId);
  const list = storageKeyScope ?? triageScope ?? "workItems";
  const g = useWiGridLogic(
    { list, results, loading, triageScope, extraColumns, extraColumnLabel, activeExternalFilterCount, onClearExternalFilters, autoFocus },
    state,
  );
  useDropOverridesOnRefetch(dataUpdatedAt, state.setItemOverrides);
  usePublishAgentListScope(
    agentList && searched
      ? wiAgentList(agentList, g.displayed, () => wiFilterNotes(state.columnFilters, state.staleOnly))
      : undefined,
  );
  const investigation = useWorkItemInvestigation(g.checkedItems.length ? g.checkedItems : g.selectedItem ? [g.selectedItem] : []);
  const investigateButton = (
    <InvestigateSplitButton {...investigation} title="Investigate selected work items (I)" secondaryAction={investigateAllAction} />
  );
  const selectedForAgent = g.selectedItem;
  const waitingTitle = useWaitingNotesTitle('work-item', g.selectedItem?.id);
  usePublishAgentSubject(
    selectedForAgent
      ? {
          kind: 'work-item',
          id: selectedForAgent.id,
          title: selectedForAgent.title,
          organizationId: selectedForAgent.organizationId,
          projectId: selectedForAgent.projectId,
          webUrl: selectedForAgent.webUrl,
        }
      : null,
  );
  // Duplicate flow: the preview panel hands over a prefilled draft (D key or
  // the header button) and the create dialog finishes the job.
  const [duplicateDraft, setDuplicateDraft] = useState<CreateWorkItemDraft | null>(null);
  const snoozeFallbackItems = useMemo(
    () =>
      new Map(
        results.map((item) => [
          String(item.id),
          { title: item.title, subtitle: item.state, webUrl: item.webUrl },
        ]),
      ),
    [results],
  );

  const previewStorageKey = storageKeyScope
    ? `${WORK_ITEM_PREVIEW_WIDTH_STORAGE_KEY}:${storageKeyScope}`
    : WORK_ITEM_PREVIEW_WIDTH_STORAGE_KEY;

  /** Back from the Done / Snoozed list to the open one, keeping keyboard focus in the grid. */
  function leaveStateView() {
    state.setShowDone(false);
    state.setShowSnoozed(false);
    window.setTimeout(focusPrimaryGrid, 0);
  }
  const stateView = state.showSnoozed ? 'Snoozed' : state.showDone ? 'Done' : null;

  const gridPane = (
    <div data-grid-focus-fallback="true" tabIndex={-1}
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-card"
      onKeyDown={(event) => {
        // Escape from the Done / Snoozed list (rows or status bar) goes back to the open list.
        if (event.key !== 'Escape' || !stateView || state.openFilterCol || g.checkedItems.length > 0) return;
        if (isEditableTarget(event.target)) return;
        event.preventDefault();
        leaveStateView();
      }}
    >
      {state.showSnoozed && snoozeOrganizationId ? (
        <SnoozedItemsPanel
          organizationId={snoozeOrganizationId}
          itemType="work_item"
          fallbackItems={snoozeFallbackItems}
          onUnsnoozed={() =>
            invalidateWorkItemSnoozeCaches(state.queryClient, snoozeOrganizationId)
          }
        />
      ) : (
      <div ref={state.setGridScrollNode} className="min-h-0 flex-1 overflow-y-auto overflow-x-auto [overflow-anchor:none]">
        <div ref={state.gridRef} style={{ minWidth: state.gridMinWidth }}>
          <WiGridHeader
            displayed={g.displayed}
            checkedIds={state.checkedIds}
            setCheckedIds={state.setCheckedIds}
            setLastCheckedIndex={state.setLastCheckedIndex}
            wiColTemplate={state.wiColTemplate}
            visibleColumns={state.shownColumns}
            sort={state.sort}
            onSort={state.applyWiSort}
            columnFilters={state.columnFilters}
            onFilterOpen={g.openFilter}
            columnResizeProps={state.columnResizeProps}
            columnDrag={columnDrag}
            extraColumns={extraColumns}
            extraColumnLabel={extraColumnLabel}
          />
          <WiGridBody
            list={list} sort={state.sort}
            scroller={state.scrollerAttached}
            showBlockingLoading={g.showBlockingLoading}
            searched={searched}
            sorted={g.sorted}
            displayed={g.displayed}
            emptyMessage={emptyMessage}
            emptyContent={emptyContent}
            clearAllFilters={g.clearAllFilters}
            selectedIndex={g.selectedIndex}
            checkedIds={state.checkedIds}
            unreadKeys={g.unreadKeys}
            wiColTemplate={state.wiColTemplate}
            visibleColumns={state.shownColumns}
            extraColumns={extraColumns}
            staleThresholdDays={g.staleThresholdDays}
            rowColorRules={g.rowColorRules}
            rowRefs={state.rowRefs}
            setSelectedIndex={g.setSelectedIndex}
            handleCheckboxChange={g.handleCheckboxChange}
            onShiftRangeSelect={g.selectRangeTo}
            onCtrlToggleSelect={g.toggleSelectionAt}
            onClearSelection={g.clearCheckedIds}
          />
        </div>
      </div>
      )}
      <WiGridStatusBar
        loading={loading}
        searched={searched}
        hasActiveColumnFilters={g.hasActiveColumnFilters}
        displayed={g.displayed}
        sorted={g.sorted}
        dataUpdatedAt={dataUpdatedAt}
        isFetching={isFetching}
        triageScope={triageScope}
        showDone={state.showDone}
        setShowDone={state.setShowDone}
        archivedKeys={g.archivedKeys}
        snoozeEnabled={state.snoozeEnabled}
        showSnoozed={state.showSnoozed}
        setShowSnoozed={state.setShowSnoozed}
        snoozedCount={state.snoozedKeys.size}
        activeFilterCount={g.activeFilterCount}
        clearAllFilters={g.clearAllFilters}
        staleOnly={state.staleOnly}
        setStaleOnly={state.setStaleOnly}
        staleCount={g.staleCount}
        staleThresholdDays={g.staleThresholdDays}
        fitWidths={{ auto: state.autoColumnWidths, onFit: state.resetColumnWidths }}
        setColumnMenuRect={state.setColumnMenuRect}
      />
    </div>
  );

  const previewToolbar = usePreviewToolbarSlot();
  const { setCustomPreviewFields } = state;
  // Stable so the memoized preview skips re-rendering while the grid scrolls.
  const handleCustomPreviewFieldsChange = useCallback((fields: CustomPreviewField[]) => {
    storeCustomPreviewFields(fields);
    setCustomPreviewFields(fields);
  }, [setCustomPreviewFields]);
  const handleDuplicate = useCallback((draft: WorkItemDuplicateDraft) =>
    setDuplicateDraft({
      projectId: draft.projectId,
      workItemType: draft.workItemType ?? undefined,
      title: draft.title,
      priority: draft.priority ?? undefined,
      areaPath: draft.areaPath ?? undefined,
      iterationPath: draft.iterationPath ?? undefined,
      tags: draft.tags.join("; "),
      assignedTo: draft.assignedTo ?? undefined,
    }), []);
  const previewPane = (
    <PreviewToolbarSlotProvider value={previewToolbar.element}>
      <MemoWorkItemPreviewPanel
        customPreviewFields={state.customPreviewFields}
        focusCommentRequest={state.focusCommentRequest}
        onCustomPreviewFieldsChange={handleCustomPreviewFieldsChange}
        openAssigneeRequest={state.openAssigneeRequest}
        openFieldRequest={state.openFieldRequest}
        openPriorityRequest={state.openPriorityRequest}
        openStateRequest={state.openStateRequest}
        preview={g.previewQuery.data ?? null}
        previewError={g.previewQuery.isError ? commandErrorMessage(g.previewQuery.error) : null}
        previewLoading={g.previewQuery.isFetching}
        selectedItem={g.selectedItem}
        onPreviewUpdated={g.handlePreviewUpdated}
        onDuplicate={handleDuplicate}
      />
    </PreviewToolbarSlotProvider>
  );

  const resultPane = g.selectedItem ? (
    <WorkItemResultSection
      workItemId={g.selectedItem.id}
      commentModeRequest={state.resultCommentRequest}
    />
  ) : (
    <div className="flex h-full items-center justify-center p-4">
      <PreviewEmptyState message="Select a work item to see its investigation result." />
    </div>
  );

  return (
    <div
      ref={state.containerRef}
      className="flex min-h-0 flex-1 flex-col outline-none"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (!event.defaultPrevented && !isEditableTarget(event.target) && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === 'i') {
          event.preventDefault(); investigation.onRun();
        } else g.handleKeyDown(event);
      }}
      onFocusCapture={g.handleGridFocusCapture}
      onBlurCapture={g.handleGridBlurCapture}
    >
      {state.copyToast || g.bulk.bulkToast ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-md bg-foreground px-3 py-1 text-xs text-background shadow-lg"
        >
          {state.copyToast ?? g.bulk.bulkToast}
        </div>
      ) : null}
      {g.checkedItems.length > 0 ? (
        <BulkActionBar
          count={g.checkedItems.length}
          typeBreakdown={g.bulk.typeBreakdown}
          stateBreakdown={g.bulk.stateBreakdown}
          onClear={() => { state.setCheckedIds(new Set()); state.setLastCheckedIndex(null); }}
          stateOpen={g.bulk.bulkStateOpen}
          onStateOpenChange={(open) => {
            g.bulk.setBulkStateOpen(open);
            if (open) {
              g.bulk.setBulkAssignOpen(false);
              g.bulk.setBulkPriorityOpen(false);
            }
          }}
          stateOptions={g.bulk.bulkStateOptions}
          stateLoading={g.bulk.stateLoading}
          statePending={g.bulk.bulkStateMutation.isPending}
          onStateSelect={(s) => g.bulk.bulkStateMutation.mutate(s)}
          assignOpen={g.bulk.bulkAssignOpen}
          onAssignOpenChange={(open) => {
            g.bulk.setBulkAssignOpen(open);
            if (!open) g.bulk.setBulkAssignQuery("");
            if (open) {
              g.bulk.setBulkStateOpen(false);
              g.bulk.setBulkPriorityOpen(false);
            }
          }}
          assignQuery={g.bulk.bulkAssignQuery}
          onAssignQueryChange={g.bulk.setBulkAssignQuery}
          assignOptions={g.bulk.bulkAssignOptions}
          assignLoading={g.bulk.bulkAssignLoading}
          assignPending={g.bulk.bulkAssignMutation.isPending}
          onAssignSelect={(candidate) => g.bulk.bulkAssignMutation.mutate(candidate)}
          priorityOpen={g.bulk.bulkPriorityOpen}
          onPriorityOpenChange={(open) => {
            g.bulk.setBulkPriorityOpen(open);
            if (open) {
              g.bulk.setBulkStateOpen(false);
              g.bulk.setBulkAssignOpen(false);
            }
          }}
          priorityPending={g.bulk.bulkPriorityMutation.isPending}
          onPrioritySelect={(priority) => g.bulk.bulkPriorityMutation.mutate(priority)}
          tagsPending={g.bulk.bulkTagsMutation.isPending}
          onTagsApply={(tag, mode) => g.bulk.bulkTagsMutation.mutate({ tag, mode })}
          extraActions={investigateButton}
          snoozePending={state.snoozeMutation.isPending}
          onSnoozeOpen={(anchorRect) => {
            state.snoozeTargetRef.current = [...g.checkedItems];
            state.setSnoozeAnchorRect(anchorRect);
          }}
        />
      ) : null}
      {g.bulk.bulkFailures.length > 0 ? (
        <BulkFailurePanel
          failures={g.bulk.bulkFailures}
          onDismiss={() => g.bulk.setBulkFailures([])}
        />
      ) : null}
      {previewVisible ? (
        <DockableWorkspace
          storageKey={`${previewStorageKey}:dockview:v1`}
          panels={[
            { id: 'grid', title: 'Work items', content: gridPane, minWidth: 480, listShare: triageScope ? undefined : 0.51, headerActions: (
              <div className="flex h-full min-w-0 items-center gap-1">
                {stateView ? <ListStateChip label={stateView} onClear={leaveStateView} /> : null}
                {filterBar}
                {!g.checkedItems.length && g.selectedItem ? investigateButton : null}
              </div>
            ) },
            {
              id: 'preview',
              title: 'Preview',
              content: previewPane,
              headerActions: previewToolbar.slot,
              position: { relativeTo: 'grid', direction: 'right' },
              initialWidth: DEFAULT_WORK_ITEM_PREVIEW_WIDTH,
              minWidth: 300,
              maxWidth: MAX_WORK_ITEM_PREVIEW_WIDTH,
            },
            {
              // Tabbed together with Preview by default -- the investigation
              // result is auxiliary content the user can drag into its own
              // split or floating window, not something that should crowd
              // the main preview open by default.
              id: 'result',
              title: waitingTitle ?? 'Result', fold: { label: 'Result', showKey: 'r' },
              content: resultPane,
              position: { relativeTo: 'preview', direction: 'within' },
              minWidth: 320,
            },
          ] satisfies DockablePanelSpec[]}
          activatePanel={
            state.resultCommentRequest > 0
              ? { id: 'result', key: state.resultCommentRequest }
              : undefined
          }
        />
      ) : (
        <>
          <div className="flex shrink-0 items-center justify-end gap-1">{stateView ? <ListStateChip label={stateView} onClear={leaveStateView} /> : null}{filterBar}{!g.checkedItems.length && g.selectedItem ? investigateButton : null}</div>
          {gridPane}
        </>
      )}
      {state.openFilterCol && state.filterAnchorRect ? (
        <ColumnFilterDropdown
          anchorRect={state.filterAnchorRect}
          allValues={g.columnUniqueValues[state.openFilterCol] ?? []}
          activeValues={state.columnFilters[state.openFilterCol]}
          onToggle={(value) => g.toggleFilter(state.openFilterCol!, value)}
          onClearAll={() => g.clearColumnFilter(state.openFilterCol!)}
          onUncheckAll={() => g.uncheckAllColumnFilter(state.openFilterCol!)}
          onClose={() => { state.setOpenFilterCol(null); state.setFilterAnchorRect(null); }}
          restoreFocusRef={state.filterButtonRef}
        />
      ) : null}
      {state.columnMenuRect ? (
        <ColumnVisibilityMenu
          anchorRect={state.columnMenuRect}
          columns={WI_GRID_KEYS.map((key) => ({ key, label: wiSortLabels[key] }))}
          visibleColumns={state.visibleColumns}
          requiredColumns={WI_GRID_REQUIRED_COLUMNS}
          onToggle={state.toggleColumnVisibility}
          onMove={state.moveColumn}
          onReset={state.resetColumnVisibility}
          onClose={() => state.setColumnMenuRect(null)}
        >
          <WiColumnMenuSections
            organizationId={fieldColumnsSource?.organizationId}
            extraColumns={extraColumns}
            onExtraColumnsChange={onExtraColumnsChange}
          />
        </ColumnVisibilityMenu>
      ) : null}
      {duplicateDraft ? (
        <CreateWorkItemDialog
          initialDraft={duplicateDraft}
          onClose={() => setDuplicateDraft(null)}
          onCreated={(item) => {
            state.setCopyToast(`Created #${item.id} "${item.title}"`);
            window.setTimeout(() => state.setCopyToast(null), 3000);
          }}
        />
      ) : null}
      {state.snoozeAnchorRect && snoozeOrganizationId ? (
        <SnoozeMenu
          anchorRect={state.snoozeAnchorRect}
          onSnooze={(snoozeUntil) => {
            const targets = state.snoozeTargetRef.current;
            if (targets.length > 0) {
              const organizationId = snoozeOrganizationId;
              state.snoozeMutation.mutate(targets.map((target) => (
                { organizationId, itemType: "work_item", itemKey: String(target.id), snoozeUntil }
              )), {
                onSuccess: () => {
                  state.setCopyToast(`Snoozed ${targets.length} item${targets.length === 1 ? "" : "s"}`);
                  window.setTimeout(() => state.setCopyToast(null), 1500);
                },
              });
            }
            state.setSnoozeAnchorRect(null);
          }}
          onClose={() => state.setSnoozeAnchorRect(null)}
        />
      ) : null}
    </div>
  );
}
