import { useCallback, useEffect, useMemo, useState } from 'react';
import type { WorkItemSummary } from '@/lib/azdoCommands';
import { keepListPlace, listPlace } from '@/lib/listPlaces';
import { type BoardColumn, workItemKey } from './BoardColumn';

/** `key` is null while an empty column (or nothing yet) is selected. */
type BoardSelection = { column: number; card: number; key: string | null };

const NOTHING_SELECTED: BoardSelection = { column: -1, card: 0, key: null };

/**
 * Where the selected card is now. The card is followed by key, so a refetch
 * that reorders the board, or a move to another column, never turns the
 * selection (and the next key press) into a different work item.
 */
function resolveSelection(columns: BoardColumn[], selection: BoardSelection): BoardSelection {
  const { key } = selection;
  if (key !== null) {
    const item = columns[selection.column]?.items[selection.card];
    if (item && workItemKey(item) === key) return selection;
    for (const [column, { items }] of columns.entries()) {
      const card = items.findIndex((entry) => workItemKey(entry) === key);
      if (card >= 0) return { column, card, key };
    }
  }
  // The card is gone, or an empty column is selected: stay as close as possible.
  if (columns.length === 0) return NOTHING_SELECTED;
  let column = Math.min(selection.column, columns.length - 1);
  if (column < 0 || (key !== null && columns[column].items.length === 0)) {
    // Land on a populated column so the preview does not open empty.
    column = Math.max(0, columns.findIndex((entry) => entry.items.length > 0));
  }
  const { items } = columns[column];
  const card = Math.min(selection.card, Math.max(0, items.length - 1));
  return { column, card, key: items[card] ? workItemKey(items[card]) : null };
}

/** `list` names the board among all lists: its card is selected again when the reader comes back. */
export function useBoardSelection(list: string, columns: BoardColumn[]) {
  const [selection, setSelection] = useState<BoardSelection>(() => {
    const kept = listPlace(list).selected;
    return kept ? { column: -1, card: kept.index, key: kept.key } : NOTHING_SELECTED;
  });
  const selected = useMemo(() => resolveSelection(columns, selection), [columns, selection]);
  // From here on follow the card the selection fell back to.
  useEffect(() => {
    if (selected.key === null) return;
    setSelection(selected);
    keepListPlace(list, { selected: { key: selected.key, index: selected.card } });
  }, [list, selected]);

  const select = useCallback((column: number, card: number, key: string | null) => {
    setSelection((current) =>
      current.column === column && current.card === card && current.key === key
        ? current
        : { column, card, key },
    );
  }, []);

  const selectedItem: WorkItemSummary | null = columns[selected.column]?.items[selected.card] ?? null;
  return { selected, selectedItem, select };
}
