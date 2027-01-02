import {
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import {
  getAppSettings,
  listWorkItemTypeStates,
  commandErrorMessage,
  type WorkItemPreview,
  type WorkItemSummary,
} from '@/lib/azdoCommands';
import { focusPrimaryPreview, isEditableTarget } from '@/lib/utils';
import { NAVIGATE_WORK_ITEM_EVENT } from '@/lib/crossLinks';
import { openExternalUrl } from '@/lib/openExternal';
import { whenSettled } from '@/lib/settledFetch';
import { HeaderToolbarPortal } from '@/components/HeaderToolbarSlot';
import { PreviewToolbarSlotProvider, usePreviewToolbarSlot } from '@/components/PreviewToolbarSlot';
import { itemCount, ListStatusBar } from '@/components/ListStatusBar';
import { PreviewEmptyState } from '@/components/StateDisplay';
import { useActiveWorkItemSnoozes } from './useActiveWorkItemSnoozes';
import { WorkItemPreviewPanel } from './WorkItemPreviewPanel';
import {
  loadCustomPreviewFields,
  storeCustomPreviewFields,
  type CustomPreviewField,
} from './previewFieldsStorage';
import { invalidateWorkItemMutationCaches, workItemQueryKeys } from './queryKeys';
import { loadWorkItemPreview } from './loadWorkItemPreview';
import {
  type BoardColumn,
  buildColumns,
  workItemKey,
  BoardColumnView,
  BoardJumpBar,
  revealBoardCard,
} from './BoardColumn';
import { useBoardMoves } from './useBoardMoves';
import { useBoardSelection } from './useBoardSelection';
import { hasBlockingViewSwitchOverlay } from './workItemViewsShortcuts';
import { useLatestRef } from '@/lib/useLatestRef';

const NO_COLUMNS: BoardColumn[] = [];

export type { BoardColumn };
export { buildColumns };

export function WorkItemBoard({
  list,
  organizationId,
  projectId,
  results,
  loading = false,
  autoFocus = false,
}: {
  /** Names the board among all lists of the app. */
  list: string;
  organizationId: string;
  projectId: string;
  results: WorkItemSummary[];
  loading?: boolean;
  autoFocus?: boolean;
}) {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({
    queryKey: ['appSettings'],
    queryFn: getAppSettings,
    staleTime: 60_000,
  });
  const readOnly = settingsQuery.data?.readOnlyValidationModeEnabled ?? false;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [dropColumn, setDropColumn] = useState<number | null>(null);
  const [hideEmpty, setHideEmpty] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  // A card to focus once it is rendered (it may be outside the rendered window).
  const focusKeyRef = useRef<string | null>(null);
  const { overrides, moveItemToState } = useBoardMoves(results, (message) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 3000);
  });

  const snoozed = useActiveWorkItemSnoozes(organizationId);
  const effectiveResults = useMemo(
    () =>
      results.filter((item) => !snoozed.has(String(item.id))).map((item) => {
        const override = overrides.get(workItemKey(item));
        return override !== undefined ? { ...item, state: override } : item;
      }),
    [overrides, results, snoozed],
  );

  // The board groups by state, so the relevant work item types are whatever the
  // result set contains. Fetch the declared state order for each type and merge.
  const workItemTypes = useMemo(() => {
    const types = new Set<string>();
    for (const item of results) {
      if (item.workItemType) types.add(item.workItemType);
    }
    return [...types];
  }, [results]);

  const stateQueries = useQueries({
    queries: workItemTypes.map((workItemType) => ({
      queryKey: workItemQueryKeys.typeStates(organizationId, projectId, workItemType),
      queryFn: () =>
        listWorkItemTypeStates({ organizationId, projectId, workItemType }),
      enabled: !!organizationId && !!projectId && !!workItemType,
      staleTime: Infinity,
    })),
  });

  const statesLoading = stateQueries.some((query) => query.isLoading);
  const orderedStates = useMemo(() => {
    const ordered: string[] = [];
    const seen = new Set<string>();
    for (const query of stateQueries) {
      for (const state of query.data ?? []) {
        if (seen.has(state)) continue;
        seen.add(state);
        ordered.push(state);
      }
    }
    return ordered;
    // stateQueries is a fresh array each render; depend on the merged data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stateQueries.map((query) => (query.data ?? []).join(',')).join('|')]);

  const isBoardLoading =
    loading || (workItemTypes.length > 0 && statesLoading && orderedStates.length === 0);

  const allColumns = useMemo(
    () => buildColumns(effectiveResults, orderedStates),
    [effectiveResults, orderedStates],
  );
  const emptyColumnCount = useMemo(
    () => allColumns.filter((col) => col.items.length === 0).length,
    [allColumns],
  );
  // While dragging a card, reveal all empty columns so every state remains a drop target.
  const columns = useMemo(
    () => (hideEmpty && !draggingKey ? allColumns.filter((col) => col.items.length > 0) : allColumns),
    [allColumns, hideEmpty, draggingKey],
  );
  const populatedColumns = useMemo(
    () => columns.map((col, idx) => ({ col, idx })).filter(({ col }) => col.items.length > 0),
    [columns],
  );

  const { selected, selectedItem, select } = useBoardSelection(
    list,
    isBoardLoading ? NO_COLUMNS : columns,
  );
  const showsBoard = columns.length > 0 && !isBoardLoading;

  // Back on the board, the selected card can be in a column off to the side.
  const selectedColumn = useLatestRef(selected.column);
  useEffect(() => {
    if (!showsBoard) return;
    const column = containerRef.current?.querySelectorAll('[data-board-column]')[selectedColumn.current];
    column?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [showsBoard, selectedColumn]);

  const didAutoFocusRef = useRef(false);
  useEffect(() => {
    if (!autoFocus) {
      didAutoFocusRef.current = false;
      return;
    }
    if (didAutoFocusRef.current || !containerRef.current) return;
    didAutoFocusRef.current = true;
    if (!hasBlockingViewSwitchOverlay()) containerRef.current.focus();
  }, [autoFocus, showsBoard]);

  // Side preview so the board reaches feature parity with the list view
  // (edit fields / comment), reusing the same WorkItemPreviewPanel (#450).
  const [customPreviewFields, setCustomPreviewFields] = useState<CustomPreviewField[]>(
    () => loadCustomPreviewFields(),
  );
  const previewToolbar = usePreviewToolbarSlot();
  const customPreviewFieldRefs = useMemo(
    () => customPreviewFields.map((field) => field.referenceName),
    [customPreviewFields],
  );
  const customPreviewFieldSignature = customPreviewFieldRefs.join("|");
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

  function handlePreviewUpdated(preview: WorkItemPreview) {
    queryClient.setQueryData(
      workItemQueryKeys.preview(
        preview.organizationId,
        preview.projectId,
        preview.id,
        customPreviewFieldSignature,
      ),
      preview,
    );
    invalidateWorkItemMutationCaches(queryClient);
  }

  // Focuses the card a key press selected. A card that is not rendered yet is
  // scrolled into its column's window and focused when it mounts.
  function focusSelectedCard() {
    const key = focusKeyRef.current;
    if (!key) return;
    const element = cardRefs.current.get(key);
    if (element || key !== selected.key) {
      focusKeyRef.current = null;
      element?.focus();
      return;
    }
    const lists = containerRef.current?.querySelectorAll<HTMLElement>('[data-board-column] [role="listbox"]');
    const list = lists?.[selected.column];
    if (list) revealBoardCard(list, selected.card);
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(focusSelectedCard, [selected]);

  const registerCard = useCallback((key: string, element: HTMLDivElement | null) => {
    if (!element) {
      // Scrolling can unmount the focused card; keep the keyboard on the board.
      if (cardRefs.current.get(key)?.contains(document.activeElement)) {
        queueMicrotask(() => {
          if (document.activeElement === document.body) containerRef.current?.focus({ preventScroll: true });
        });
      }
      cardRefs.current.delete(key);
      return;
    }
    cardRefs.current.set(key, element);
    if (focusKeyRef.current === key) {
      focusKeyRef.current = null;
      element.focus();
    }
  }, []);

  function selectCard(column: number, card: number) {
    const item = columns[column]?.items[card];
    focusKeyRef.current = item ? workItemKey(item) : null;
    if (focusKeyRef.current && focusKeyRef.current === selected.key) focusSelectedCard();
    else select(column, card, focusKeyRef.current);
  }

  const handleDragStartCard = useCallback((key: string) => {
    if (readOnly) return;
    setDraggingKey(key);
  }, [readOnly]);

  const endDrag = useCallback(() => {
    setDraggingKey(null);
    setDropColumn(null);
  }, []);

  function handleDragOverColumn(columnIndex: number, event: DragEvent<HTMLDivElement>) {
    if (readOnly || !draggingKey) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropColumn(columnIndex);
  }

  function handleDropColumn(columnIndex: number, event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDropColumn(null);
    if (readOnly) {
      setDraggingKey(null);
      return;
    }
    const key = event.dataTransfer.getData('text/plain') || draggingKey;
    setDraggingKey(null);
    if (!key) return;
    const item = effectiveResults.find((entry) => workItemKey(entry) === key);
    const target = columns[columnIndex];
    if (!item || !target) return;
    moveItemToState(item, target.state);
  }

  function moveSelectedCardToColumn(delta: number) {
    if (readOnly || !selectedItem) return;
    const targetIndex = selected.column + delta;
    const target = columns[targetIndex];
    if (!target) return;
    // The selection and the focus both follow the card by key.
    focusKeyRef.current = workItemKey(selectedItem);
    moveItemToState(selectedItem, target.state);
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (isEditableTarget(event.target) || columns.length === 0) return;
    if (event.metaKey || event.altKey) return;
    const column = columns[selected.column];
    if (!column) return;

    // Shift+Arrow moves the selected card to the adjacent state column.
    if (event.shiftKey) {
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        moveSelectedCardToColumn(1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        moveSelectedCardToColumn(-1);
      }
      return;
    }
    if (event.ctrlKey) return;

    if (event.key === 'ArrowDown' || event.key === 'j' || event.key === 'J') {
      event.preventDefault();
      selectCard(selected.column, Math.min(selected.card + 1, Math.max(0, column.items.length - 1)));
    } else if (event.key === 'ArrowUp' || event.key === 'k' || event.key === 'K') {
      event.preventDefault();
      selectCard(selected.column, Math.max(selected.card - 1, 0));
    } else if (event.key === 'ArrowRight' || event.key === 'l' || event.key === 'L') {
      event.preventDefault();
      const next = Math.min(selected.column + 1, columns.length - 1);
      const cardCount = columns[next]?.items.length ?? 0;
      selectCard(next, Math.min(selected.card, Math.max(0, cardCount - 1)));
    } else if (event.key === 'ArrowLeft' || event.key === 'h' || event.key === 'H') {
      event.preventDefault();
      const prev = Math.max(selected.column - 1, 0);
      const cardCount = columns[prev]?.items.length ?? 0;
      selectCard(prev, Math.min(selected.card, Math.max(0, cardCount - 1)));
    } else if (event.key === 'Home') {
      event.preventDefault();
      selectCard(selected.column, 0);
    } else if (event.key === 'End') {
      event.preventDefault();
      selectCard(selected.column, Math.max(0, column.items.length - 1));
    } else if (event.key === 'o' || event.key === 'O') {
      event.preventDefault();
      if (selectedItem?.webUrl) openExternalUrl(selectedItem.webUrl);
    } else if (event.key === 'Enter') {
      // Let focused buttons/links inside a card (such as #ID) handle Enter natively.
      if (event.target instanceof Element && event.target.closest('button, a')) return;
      event.preventDefault();
      // Below `lg` the side preview column is CSS-hidden, so open the dialog instead.
      const previewPane = document.querySelector<HTMLElement>('[data-focus-pane="board-preview"]');
      if (previewPane && window.getComputedStyle(previewPane).display !== 'none') {
        focusPrimaryPreview();
      } else if (selectedItem) {
        window.dispatchEvent(
          new CustomEvent(NAVIGATE_WORK_ITEM_EVENT, {
            detail: {
              item: selectedItem,
              organizationId: selectedItem.organizationId,
              workItemId: selectedItem.id,
            },
          }),
        );
      }
    }
  }

  if (isBoardLoading) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
        Loading board…
      </div>
    );
  }

  if (columns.length === 0) {
    return <PreviewEmptyState message="No work items to display on the board." />;
  }

  function jumpToColumn(columnIndex: number) {
    selectCard(columnIndex, 0);
    const state = columns[columnIndex]?.state;
    if (state) {
      containerRef.current
        ?.querySelector<HTMLElement>(`[data-board-column="${CSS.escape(state)}"]`)
        ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-[0_1px_3px_hsl(220_30%_20%/0.10),0_4px_12px_hsl(220_30%_20%/0.06)]">
      <HeaderToolbarPortal>
        <BoardJumpBar
          populatedColumns={populatedColumns}
          selectedColumn={selected.column}
          emptyColumnCount={emptyColumnCount}
          hideEmpty={hideEmpty}
          onJump={jumpToColumn}
          onToggleHideEmpty={() => setHideEmpty((current) => !current)}
        />
      </HeaderToolbarPortal>
      <div className="flex min-h-0 min-w-0 flex-1 gap-2 p-2">
        {/* The columns scroll sideways, so the focus frame is drawn by a box that does not. */}
        <div data-focus-frame className="flex min-h-0 min-w-0 flex-1">
          <div
            ref={containerRef}
            data-focus-pane="board"
            data-pane-focus-target="true"
            data-pane-arrow-keys="local"
            tabIndex={-1}
            role="group"
            aria-label={
              readOnly
                ? "Work item board. Read-only mode: cards cannot be moved. Use arrow keys to move between cards, Enter to open the preview."
                : "Work item board. Use arrow keys to move between cards, Shift+Arrow to change a card's state, Enter to open the preview."
            }
            onKeyDown={handleKeyDown}
            className="flex min-h-0 min-w-0 flex-1 gap-2 overflow-x-auto pb-1 outline-none"
          >
            {toast ? (
              <div role="alert" aria-live="assertive" className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-md bg-foreground px-3 py-1 text-xs text-background shadow-lg">
                {toast}
              </div>
            ) : null}
            {columns.map((column, columnIndex) => (
              <BoardColumnView
                key={column.state}
                list={`${list}:${column.state}`}
                column={column}
                columnIndex={columnIndex}
                selectedKey={columnIndex === selected.column ? selected.key : null}
                draggingKey={draggingKey}
                dropActive={dropColumn === columnIndex}
                readOnly={readOnly}
                registerCard={registerCard}
                onSelectCard={select}
                onDragStartCard={handleDragStartCard}
                onDragEndCard={endDrag}
                onDragOverColumn={handleDragOverColumn}
                onDragLeaveColumn={() => setDropColumn(null)}
                onDropColumn={handleDropColumn}
              />
            ))}
          </div>
        </div>
        <div className="hidden w-[340px] shrink-0 overflow-hidden rounded-md border border-border bg-card lg:flex lg:flex-col xl:w-[380px] [&>aside]:rounded-none [&>aside]:border-0 [&>aside]:shadow-none" data-focus-pane="board-preview" tabIndex={-1}>
          <div className="flex h-7 shrink-0 items-center justify-between border-b border-border bg-muted px-2.5 text-xs">
            <span className="font-semibold text-foreground">Preview</span>
            {previewToolbar.slot}
          </div>
          <PreviewToolbarSlotProvider value={previewToolbar.element}>
            <WorkItemPreviewPanel
              customPreviewFields={customPreviewFields}
              onCustomPreviewFieldsChange={(fields) => {
                storeCustomPreviewFields(fields);
                setCustomPreviewFields(fields);
              }}
              preview={previewQuery.data ?? null}
              previewError={previewQuery.isError ? commandErrorMessage(previewQuery.error) : null}
              previewLoading={previewQuery.isFetching}
              selectedItem={selectedItem}
              onPreviewUpdated={handlePreviewUpdated}
            />
          </PreviewToolbarSlotProvider>
        </div>
      </div>
      <ListStatusBar
        summary={[
          itemCount(effectiveResults.length),
          snoozed.size > 0 && `${snoozed.size} snoozed`,
          readOnly
            ? "Read-only · Arrows move · Enter preview"
            : "Arrows move · Shift+Arrow changes state · Enter preview",
        ]}
        helpSection="work-items"
      />
    </div>
  );
}
