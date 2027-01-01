import { Eye, EyeOff } from 'lucide-react';
import {
  type DragEvent,
  memo,
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
} from 'react';
import { useVirtualRowWindow } from '@/lib/useGridVirtualizer';
import { useHoldRows } from '@/lib/useHoldRows';
import { type WorkItemSummary } from '@/lib/azdoCommands';
import { openExternalUrl } from '@/lib/openExternal';
import { splitWorkItemTags } from './workItemsGridHelpers';
import { workItemTypeColor } from '@/lib/workItemColors';
import { workItemPriorityDotClass } from './WorkItemBadges';
import { SEGMENT_GROUP, segmentClass } from '@/components/segmentedFilter';
import { LinkedPullRequestBadge } from './LinkedPullRequestBadge';

const PRIORITY_REFERENCE_NAME = 'Microsoft.VSTS.Common.Priority';
// Columns taller than this switch to a windowed (virtual) render so a state with
// hundreds of cards does not mount every node at once.
const BOARD_VIRTUALIZE_THRESHOLD = 20;
export const BOARD_CARD_HEIGHT = 90;
const BOARD_CARD_GAP = 8;
const BOARD_ROW_STRIDE = BOARD_CARD_HEIGHT + BOARD_CARD_GAP;
const BOARD_OVERSCAN = 6;
const UNKNOWN_STATE_COLUMN = '(no state)';

export function workItemKey(item: Pick<WorkItemSummary, 'organizationId' | 'projectId' | 'id'>): string {
  return `${item.organizationId}:${item.projectId}:${item.id}`;
}

function cardPriority(item: WorkItemSummary): string | null {
  return (
    item.extraFields.find(
      (field) => field.referenceName.toLowerCase() === PRIORITY_REFERENCE_NAME.toLowerCase(),
    )?.value ?? null
  );
}

export function columnStateKey(state: string | null): string {
  return state && state.trim() ? state : UNKNOWN_STATE_COLUMN;
}

export type BoardColumn = {
  state: string;
  items: WorkItemSummary[];
};

export function buildColumns(
  items: WorkItemSummary[],
  orderedStates: string[],
): BoardColumn[] {
  const grouped = new Map<string, WorkItemSummary[]>();
  for (const item of items) {
    const key = columnStateKey(item.state);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(item);
  }
  const columns: BoardColumn[] = [];
  const seen = new Set<string>();
  // Defined states first, in their declared order.
  for (const state of orderedStates) {
    columns.push({ state, items: grouped.get(state) ?? [] });
    seen.add(state);
  }
  // Then any states present in the results that the type definition did not list
  // (e.g. mixed work item types, custom states), in encounter order.
  for (const item of items) {
    const key = columnStateKey(item.state);
    if (seen.has(key)) continue;
    seen.add(key);
    columns.push({ state: key, items: grouped.get(key) ?? [] });
  }
  return columns;
}

/** Scrolls a column just far enough that the card at `index` is inside it. */
export function revealBoardCard(scroller: HTMLElement, index: number) {
  const top = index * BOARD_ROW_STRIDE;
  const bottom = top + BOARD_ROW_STRIDE + BOARD_CARD_GAP;
  if (top < scroller.scrollTop) scroller.scrollTop = top;
  else if (bottom > scroller.scrollTop + scroller.clientHeight) {
    scroller.scrollTop = bottom - scroller.clientHeight;
  }
  // focusSelectedCard runs in an effect. Flush the window after React commits.
  queueMicrotask(() => scroller.dispatchEvent(new Event('scroll')));
}

// Memoized so a key press renders the cards that change, not the whole board.
const BoardCard = memo(function BoardCard({
  item,
  columnIndex,
  cardIndex,
  selected,
  dragging,
  readOnly = false,
  registerCard,
  onSelectCard,
  onDragStartCard,
  onDragEndCard,
}: {
  item: WorkItemSummary;
  columnIndex: number;
  cardIndex: number;
  selected: boolean;
  dragging: boolean;
  readOnly?: boolean;
  registerCard: (key: string, element: HTMLDivElement | null) => void;
  onSelectCard: (columnIndex: number, cardIndex: number, key: string) => void;
  onDragStartCard: (key: string) => void;
  onDragEndCard: () => void;
}) {
  const key = workItemKey(item);
  const cardRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    registerCard(key, cardRef.current);
    return () => registerCard(key, null);
  }, [key, registerCard]);
  const onSelect = () => onSelectCard(columnIndex, cardIndex, key);
  const priority = cardPriority(item);
  const tags = splitWorkItemTags(item.tags);
  const typeColor = workItemTypeColor(item.workItemType ?? "");
  return (
    <div
      ref={cardRef}
      role="option"
      aria-selected={selected}
      tabIndex={selected ? 0 : -1}
      draggable={!readOnly}
      onClick={onSelect}
      onFocus={onSelect}
      onDragStart={(event) => {
        if (readOnly) {
          event.preventDefault();
          return;
        }
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', key);
        onDragStartCard(key);
      }}
      onDragEnd={onDragEndCard}
      className={`flex flex-col gap-1 rounded-md border bg-card p-2 text-left outline-none transition-colors focus:ring-2 focus:ring-inset focus:ring-ring ${
        dragging ? 'opacity-40' : ''
      } ${selected ? 'border-primary bg-secondary' : 'border-border hover:bg-muted/60'}`}
      style={{ height: BOARD_CARD_HEIGHT, cursor: readOnly ? 'default' : 'grab' }}
    >
      <div className="flex items-center gap-1.5 text-3xs text-muted-foreground">
        {item.workItemType ? (
          <span className="inline-flex min-w-0 items-center gap-1 truncate font-medium">
            <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ backgroundColor: typeColor }} aria-hidden="true" />
            <span className="truncate">{item.workItemType}</span>
          </span>
        ) : null}
        <span className="ml-auto inline-flex shrink-0 items-center gap-1">
          <LinkedPullRequestBadge item={item} />
          {priority ? (
            <span
              className="inline-flex shrink-0 items-center gap-1 rounded border border-border px-1 font-mono"
              title={`Priority ${priority}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${workItemPriorityDotClass(priority)}`} aria-hidden="true" />
              P{priority}
            </span>
          ) : null}
        </span>
      </div>
      <span className="line-clamp-2 text-xs font-medium leading-tight text-foreground" title={item.title}>
        {item.title}
      </span>
      <div className="mt-auto flex items-center justify-between gap-2 text-2xs text-muted-foreground">
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            if (item.webUrl) openExternalUrl(item.webUrl);
          }}
          className="shrink-0 font-mono text-link hover:underline"
          title={`#${item.id}`}
        >
          #{item.id}
        </button>
        {tags.length > 0 ? (
          <span className="min-w-0 truncate text-3xs text-muted-foreground" title={tags.join(', ')}>
            {tags[0]}{tags.length > 1 ? ` +${tags.length - 1}` : ''}
          </span>
        ) : null}
        <span className="min-w-0 flex-1 truncate text-right" title={item.assignedTo ?? 'Unassigned'}>
          {item.assignedTo ?? 'Unassigned'}
        </span>
      </div>
    </div>
  );
});

/** Goes in the app header, so that the columns start right under the views row. */
export function BoardJumpBar({
  populatedColumns,
  selectedColumn,
  emptyColumnCount,
  hideEmpty,
  onJump,
  onToggleHideEmpty,
}: {
  populatedColumns: { col: BoardColumn; idx: number }[];
  selectedColumn: number;
  emptyColumnCount: number;
  hideEmpty: boolean;
  onJump: (columnIndex: number) => void;
  onToggleHideEmpty: () => void;
}) {
  const currentRef = useRef<HTMLButtonElement | null>(null);
  // In a narrow window the buttons scroll sideways; keep the current column's in view.
  useEffect(() => {
    currentRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [selectedColumn]);

  return (
    <>
      <div className="min-w-16 shrink-[999] overflow-x-auto" style={{ scrollbarWidth: "none" }}>
        <div className={`${SEGMENT_GROUP} w-fit`} role="group" aria-label="Populated board columns">
          {populatedColumns.map(({ col, idx }) => (
            <button
              key={col.state}
              ref={idx === selectedColumn ? currentRef : undefined}
              type="button"
              aria-current={idx === selectedColumn ? 'true' : undefined}
              title={`Go to ${col.state}`}
              onClick={() => onJump(idx)}
              className={segmentClass(idx === selectedColumn, 'md')}
            >
              {col.state} <span className="tabular-nums">{col.items.length}</span>
            </button>
          ))}
        </div>
      </div>
      {emptyColumnCount > 0 ? (
        <button
          type="button"
          aria-pressed={hideEmpty}
          onClick={onToggleHideEmpty}
          title={`${hideEmpty ? 'Show' : 'Hide'} empty columns`}
          className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-border bg-card px-2 text-xs text-muted-foreground hover:bg-secondary"
        >
          {hideEmpty ? <Eye className="h-3.5 w-3.5" aria-hidden="true" /> : <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />}
          <span className="sr-only xl:not-sr-only">{hideEmpty ? 'Show empty' : 'Hide empty'}</span> ({emptyColumnCount})
        </button>
      ) : null}
    </>
  );
}

export function BoardColumnView({
  list,
  column,
  columnIndex,
  selectedKey,
  draggingKey,
  dropActive,
  readOnly = false,
  registerCard,
  onSelectCard,
  onDragStartCard,
  onDragEndCard,
  onDragOverColumn,
  onDragLeaveColumn,
  onDropColumn,
}: {
  /** Names the column among all lists of the app. */
  list: string;
  column: BoardColumn;
  columnIndex: number;
  selectedKey: string | null;
  draggingKey: string | null;
  dropActive: boolean;
  readOnly?: boolean;
  registerCard: (key: string, element: HTMLDivElement | null) => void;
  onSelectCard: (columnIndex: number, cardIndex: number, key: string) => void;
  onDragStartCard: (key: string) => void;
  onDragEndCard: () => void;
  onDragOverColumn: (columnIndex: number, event: DragEvent<HTMLDivElement>) => void;
  onDragLeaveColumn: () => void;
  onDropColumn: (columnIndex: number, event: DragEvent<HTMLDivElement>) => void;
}) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const count = column.items.length;
  const virtualize = count > BOARD_VIRTUALIZE_THRESHOLD;
  const range = useVirtualRowWindow(virtualize ? scroller : null, {
    rowCount: count, rowHeight: BOARD_ROW_STRIDE, overscan: BOARD_OVERSCAN,
  });
  useHoldRows(scroller, { list, rows: column.items, keyOf: workItemKey, rowHeight: BOARD_ROW_STRIDE, viewKey: '' });
  // Filtering can remove the entire old window before the browser clamps scrollTop.
  const firstRow = virtualize ? Math.min(range.firstRow,
    Math.max(0, count - range.visibleRowCount - BOARD_OVERSCAN)) : 0;
  const lastRow = virtualize ? range.lastRow : count;
  const rows = column.items.slice(firstRow, lastRow);
  const topPad = virtualize ? firstRow * BOARD_ROW_STRIDE : 0;
  const bottomPad = virtualize ? Math.max(0, column.items.length - lastRow) * BOARD_ROW_STRIDE : 0;

  return (
    // An empty state stays visible as a drop target but gives its room to the others.
    <div
      data-board-column={column.state}
      className={`flex min-h-0 shrink-0 flex-col rounded-md border border-border [--surface:color-mix(in_srgb,hsl(var(--muted))_30%,hsl(var(--card)))] bg-[color:var(--surface)] ${column.items.length === 0 ? 'w-fit min-w-20 max-w-40' : 'w-60'}`}
    >
      <div className="flex items-center justify-between gap-1 border-b border-border px-1.5 py-2">
        <span className="truncate text-xs font-semibold" title={column.state}>
          {column.state}
        </span>
        <span className="shrink-0 rounded bg-secondary px-1.5 text-2xs text-muted-foreground">
          {column.items.length}
        </span>
      </div>
      <div
        ref={setScroller}
        role="listbox"
        aria-label={`${column.state} (${column.items.length})`}
        onDragOver={(event) => onDragOverColumn(columnIndex, event)}
        onDragLeave={onDragLeaveColumn}
        onDrop={(event) => onDropColumn(columnIndex, event)}
        className={`min-h-0 flex-1 overflow-auto rounded-b-md p-2 ${dropActive ? 'bg-primary/10 ring-2 ring-inset ring-primary' : ''}`}
      >
        {column.items.length === 0 ? (
          <p className="px-1 py-2 text-2xs text-muted-foreground">No items</p>
        ) : (
          <div style={{ paddingTop: topPad, paddingBottom: bottomPad }}>
            <div className="flex flex-col" style={{ gap: BOARD_CARD_GAP }}>
              {rows.map((item, index) => {
                const key = workItemKey(item);
                return (
                  <BoardCard
                    key={key}
                    item={item}
                    columnIndex={columnIndex}
                    cardIndex={firstRow + index}
                    selected={selectedKey === key}
                    dragging={draggingKey === key}
                    readOnly={readOnly}
                    registerCard={registerCard}
                    onSelectCard={onSelectCard}
                    onDragStartCard={onDragStartCard}
                    onDragEndCard={onDragEndCard}
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
