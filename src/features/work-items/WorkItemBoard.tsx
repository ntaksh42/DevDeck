import {
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import {
  getWorkItemPreview,
  listWorkItemTypeStates,
  setWorkItemsState,
  commandErrorMessage,
  type WorkItemPreview,
  type WorkItemSummary,
} from '@/lib/azdoCommands';
import { focusPrimaryPreview, isEditableTarget } from '@/lib/utils';
import { openExternalUrl } from '@/lib/openExternal';
import { useActiveWorkItemSnoozes } from './useActiveWorkItemSnoozes';
import { WorkItemPreviewPanel } from './WorkItemPreviewPanel';
import {
  loadCustomPreviewFields,
  storeCustomPreviewFields,
  type CustomPreviewField,
} from './previewFieldsStorage';
import { invalidateWorkItemMutationCaches, workItemQueryKeys } from './queryKeys';
import {
  type BoardColumn,
  buildColumns,
  workItemKey,
  columnStateKey,
  BoardColumnView,
} from './BoardColumn';

export type { BoardColumn };
export { buildColumns };

export function WorkItemBoard({
  organizationId,
  projectId,
  results,
  loading = false,
  autoFocus = false,
}: {
  organizationId: string;
  projectId: string;
  results: WorkItemSummary[];
  loading?: boolean;
  autoFocus?: boolean;
}) {
  const queryClient = useQueryClient();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Map<string, HTMLDivElement | null>>(new Map());
  // Optimistic state overrides keyed by work item key.
  const [overrides, setOverrides] = useState<Map<string, string>>(new Map());
  const [selected, setSelected] = useState<{ column: number; card: number }>({ column: 0, card: 0 });
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [dropColumn, setDropColumn] = useState<number | null>(null);
  const [hideEmpty, setHideEmpty] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const focusKeyRef = useRef<string | null>(null);
  // A card just moved to another column; its new row index is only known once
  // `columns` has been rebuilt from the optimistic override.
  const movedCardKeyRef = useRef<string | null>(null);

  // Keys whose move is still being saved; their override must survive a refetch
  // that lands before the save does.
  const pendingMovesRef = useRef<Set<string>>(new Set());
  // Fresh results are the truth (including changes made in the preview or by
  // someone else), so overrides for settled moves are dropped.
  useEffect(() => {
    setOverrides((current) => {
      if (current.size === 0) return current;
      const next = new Map([...current].filter(([key]) => pendingMovesRef.current.has(key)));
      return next.size === current.size ? current : next;
    });
  }, [results]);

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

  // Keep the selection in range as columns/cards change, and follow a card that
  // was just moved to another column to wherever that column ordered it.
  useEffect(() => {
    const movedKey = movedCardKeyRef.current;
    if (movedKey) {
      for (const [columnIndex, column] of columns.entries()) {
        const cardIndex = column.items.findIndex((item) => workItemKey(item) === movedKey);
        if (cardIndex >= 0) {
          movedCardKeyRef.current = null;
          setSelected({ column: columnIndex, card: cardIndex });
          return;
        }
      }
      // The card is not in the rebuilt columns (e.g. the move was rolled back);
      // fall through to the range clamp rather than holding a stale key.
      movedCardKeyRef.current = null;
    }
    setSelected((current) => {
      if (columns.length === 0) return { column: 0, card: 0 };
      const clamped = Math.min(current.column, columns.length - 1);
      // If the currently selected column is empty, land on the first populated
      // column so the preview opens with a real item instead of a dead empty pane.
      const column =
        (columns[clamped]?.items.length ?? 0) > 0
          ? clamped
          : Math.max(0, columns.findIndex((c) => c.items.length > 0));
      const cardCount = columns[column]?.items.length ?? 0;
      const card = cardCount === 0 ? 0 : Math.min(current.card, cardCount - 1);
      return { column, card };
    });
  }, [columns]);

  const didAutoFocusRef = useRef(false);
  useEffect(() => {
    if (!autoFocus) {
      didAutoFocusRef.current = false;
      return;
    }
    if (didAutoFocusRef.current || !containerRef.current) return;
    didAutoFocusRef.current = true;
    containerRef.current.focus();
  }, [autoFocus, loading, results.length]);

  const selectedItem = columns[selected.column]?.items[selected.card] ?? null;
  const selectedKey = selectedItem ? workItemKey(selectedItem) : null;

  // Side preview so the board reaches feature parity with the list view
  // (edit fields / comment), reusing the same WorkItemPreviewPanel (#450).
  const [customPreviewFields, setCustomPreviewFields] = useState<CustomPreviewField[]>(
    () => loadCustomPreviewFields(),
  );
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
    queryFn: () =>
      getWorkItemPreview({
        organizationId: selectedItem?.organizationId,
        projectId: selectedItem?.projectId ?? "",
        workItemId: selectedItem?.id ?? 0,
        customFields: customPreviewFieldRefs,
      }),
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

  // After a keyboard move, focus the newly selected card so navigation keeps
  // working from the new state column.
  useEffect(() => {
    const key = focusKeyRef.current;
    if (!key) return;
    focusKeyRef.current = null;
    window.setTimeout(() => cardRefs.current.get(key)?.focus(), 0);
  }, [selectedKey]);

  function registerCard(key: string, element: HTMLDivElement | null) {
    if (element) cardRefs.current.set(key, element);
    else cardRefs.current.delete(key);
  }

  function selectCard(column: number, card: number, focusCard = false) {
    if (focusCard) {
      const item = columns[column]?.items[card];
      if (item) focusKeyRef.current = workItemKey(item);
    }
    setSelected({ column, card });
  }

  async function moveItemToState(item: WorkItemSummary, targetState: string) {
    const key = workItemKey(item);
    const previousState = item.state;
    if (columnStateKey(previousState) === columnStateKey(targetState)) return;
    // Optimistically move the card; keep selection on it so the user can chain moves.
    setOverrides((current) => {
      const next = new Map(current);
      next.set(key, targetState);
      return next;
    });
    focusKeyRef.current = key;
    pendingMovesRef.current.add(key);
    try {
      const [result] = await setWorkItemsState({
        organizationId: item.organizationId,
        projectId: item.projectId,
        workItemIds: [item.id],
        state: targetState,
      });
      if (result?.error) throw new Error(result.error);
      invalidateWorkItemMutationCaches(queryClient);
    } catch (error) {
      // Roll back the optimistic move.
      setOverrides((current) => {
        const next = new Map(current);
        if (previousState === null) next.delete(key);
        else next.set(key, previousState);
        return next;
      });
      setToast(`Move failed: ${commandErrorMessage(error)}`);
      window.setTimeout(() => setToast(null), 3000);
    } finally {
      pendingMovesRef.current.delete(key);
    }
  }

  function handleDragOverColumn(columnIndex: number, event: DragEvent<HTMLDivElement>) {
    if (!draggingKey) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropColumn(columnIndex);
  }

  function handleDropColumn(columnIndex: number, event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDropColumn(null);
    const key = event.dataTransfer.getData('text/plain') || draggingKey;
    setDraggingKey(null);
    if (!key) return;
    const item = effectiveResults.find((entry) => workItemKey(entry) === key);
    const target = columns[columnIndex];
    if (!item || !target) return;
    void moveItemToState(item, target.state);
  }

  function moveSelectedCardToColumn(delta: number) {
    if (!selectedItem) return;
    const targetIndex = selected.column + delta;
    const target = columns[targetIndex];
    if (!target) return;
    const movedKey = workItemKey(selectedItem);
    void moveItemToState(selectedItem, target.state);
    // The moved card lands wherever the target column's ordering puts it, which
    // is not the row index it occupied in the old column. Carrying the old index
    // over would highlight (and then move) a different work item, and would also
    // disagree with `focusKeyRef`, which follows the card by key. Track the card
    // itself instead; `movedCardKeyRef` resolves to an index once the optimistic
    // override has rebuilt the columns.
    movedCardKeyRef.current = movedKey;
    setSelected((current) => ({ column: targetIndex, card: current.card }));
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
      selectCard(selected.column, Math.min(selected.card + 1, Math.max(0, column.items.length - 1)), true);
    } else if (event.key === 'ArrowUp' || event.key === 'k' || event.key === 'K') {
      event.preventDefault();
      selectCard(selected.column, Math.max(selected.card - 1, 0), true);
    } else if (event.key === 'ArrowRight' || event.key === 'l' || event.key === 'L') {
      event.preventDefault();
      const next = Math.min(selected.column + 1, columns.length - 1);
      const cardCount = columns[next]?.items.length ?? 0;
      selectCard(next, Math.min(selected.card, Math.max(0, cardCount - 1)), true);
    } else if (event.key === 'ArrowLeft' || event.key === 'h' || event.key === 'H') {
      event.preventDefault();
      const prev = Math.max(selected.column - 1, 0);
      const cardCount = columns[prev]?.items.length ?? 0;
      selectCard(prev, Math.min(selected.card, Math.max(0, cardCount - 1)), true);
    } else if (event.key === 'Home') {
      event.preventDefault();
      selectCard(selected.column, 0, true);
    } else if (event.key === 'End') {
      event.preventDefault();
      selectCard(selected.column, Math.max(0, column.items.length - 1), true);
    } else if (event.key === 'o' || event.key === 'O') {
      event.preventDefault();
      if (selectedItem?.webUrl) openExternalUrl(selectedItem.webUrl);
    } else if (event.key === 'Enter') {
      // Move focus into the side preview so its fields/comment are editable from
      // the keyboard, matching the list view (#450).
      event.preventDefault();
      focusPrimaryPreview();
    }
  }

  if (loading || (workItemTypes.length > 0 && statesLoading && orderedStates.length === 0)) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
        Loading board…
      </div>
    );
  }

  if (columns.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
        No work items to display on the board.
      </div>
    );
  }

  function jumpToColumn(columnIndex: number) {
    selectCard(columnIndex, 0, true);
    const state = columns[columnIndex]?.state;
    if (state) {
      containerRef.current
        ?.querySelector<HTMLElement>(`[data-board-column="${CSS.escape(state)}"]`)
        ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 px-2 pb-2">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-2xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Populated board columns">
          <span>{effectiveResults.length} items:</span>
          {populatedColumns.map(({ col, idx }) => (
            <button
              key={col.state}
              type="button"
              onClick={() => jumpToColumn(idx)}
              className={`rounded border px-1.5 py-0.5 text-2xs font-medium ${
                idx === selected.column
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border bg-card text-foreground hover:bg-secondary'
              }`}
            >
              {col.state} <span className="tabular-nums">{col.items.length}</span>
            </button>
          ))}
        </div>
        {emptyColumnCount > 0 ? (
          <button
            type="button"
            aria-pressed={hideEmpty}
            onClick={() => setHideEmpty((current) => !current)}
            className={`rounded border px-2 py-0.5 text-2xs ${
              hideEmpty
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground'
            }`}
          >
            {hideEmpty ? `Show empty (${emptyColumnCount})` : `Hide empty (${emptyColumnCount})`}
          </button>
        ) : null}
      </div>
    <div className="flex min-h-0 min-w-0 flex-1 gap-3">
      <div
        ref={containerRef}
        data-focus-pane="board"
        data-pane-focus-target="true"
        data-pane-arrow-keys="local"
        tabIndex={-1}
        role="group"
        aria-label="Work item board. Use arrow keys to move between cards, Shift+Arrow to change a card's state, Enter to open the preview."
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
            column={column}
            columnIndex={columnIndex}
            selectedKey={columnIndex === selected.column ? selectedKey : null}
            draggingKey={draggingKey}
            dropActive={dropColumn === columnIndex}
            registerCard={registerCard}
            onSelectCard={(c, card) => selectCard(c, card)}
            onDragStartCard={(key) => setDraggingKey(key)}
            onDragEndCard={() => {
              setDraggingKey(null);
              setDropColumn(null);
            }}
            onDragOverColumn={handleDragOverColumn}
            onDragLeaveColumn={() => setDropColumn(null)}
            onDropColumn={handleDropColumn}
          />
        ))}
      </div>
      <div className="hidden w-[380px] shrink-0 lg:flex lg:flex-col" data-focus-pane="board-preview" tabIndex={-1}>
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
      </div>
    </div>
    </div>
  );
}
