import { useCallback, useEffect, useMemo, useState } from "react";
import { keepListPlace, listPlace } from "./listPlaces";
import { useLatestRef } from "./useLatestRef";

// Keep the focused item across refreshes; only fall back to its previous
// position when its key is no longer visible (including collapsed sections).
// `list` names the list among all lists of the app: its row is selected again
// when the reader comes back from another view.
export function useKeyedGridSelection<T>(
  list: string,
  rows: T[],
  keyOf: (row: T) => string,
  visibleIndexes?: number[],
) {
  const [selection, setSelection] = useState<{ key: string | null; index: number; waiting?: boolean }>(() => {
    const kept = listPlace(list).selected;
    return kept ? { ...kept, waiting: true } : { key: null, index: 0 };
  });
  const visiblePositions = useMemo(() => {
    if (!visibleIndexes) return undefined;
    const positions = new Map<number, number>();
    visibleIndexes.forEach((index, position) => positions.set(index, position));
    return positions;
  }, [visibleIndexes]);
  // An arrow move already supplies the index. Only search again when the
  // selected row moved or disappeared during refresh, sorting or filtering.
  const candidate = rows[selection.index];
  const keyedIndex = selection.key === null
    ? -1
    : candidate !== undefined && keyOf(candidate) === selection.key
      ? selection.index
      : rows.findIndex((row) => keyOf(row) === selection.key);
  const selectedIndex = keyedIndex >= 0 && (!visiblePositions || visiblePositions.has(keyedIndex))
    ? keyedIndex
    : visibleIndexes
      ? visibleIndexes.find((index) => index >= selection.index) ?? visibleIndexes[visibleIndexes.length - 1] ?? 0
      : Math.min(selection.index, Math.max(0, rows.length - 1));
  const selectedRow = visibleIndexes?.length === 0 ? null : rows[selectedIndex] ?? null;
  const key = selectedRow === null ? null : keyOf(selectedRow);

  // Reconcile before children render, so previews and action handlers never
  // receive an intermediate selection based on the old row number.
  // A row to come back to waits for the rows to load.
  const waiting = selection.waiting && rows.length === 0;
  if (!waiting && (key !== selection.key || selectedIndex !== selection.index)) {
    setSelection({ key, index: selectedIndex });
  }

  useEffect(() => {
    if (key !== null) keepListPlace(list, { selected: { key, index: selectedIndex } });
  }, [list, key, selectedIndex]);

  const depsRef = useLatestRef({ rows, keyOf });
  const setSelectedIndex = useCallback((index: number) => {
    const { rows, keyOf } = depsRef.current;
    const row = rows[index];
    if (row) setSelection({ key: keyOf(row), index });
  }, []);

  return { visiblePositions, selectedIndex: selectedRow === null ? -1 : selectedIndex, setSelectedIndex, selectedRow };
}
