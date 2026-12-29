import { useLayoutEffect, useRef } from "react";
import { keepListPlace, listPlace } from "./listPlaces";

/** How many rows the first rows in view moved by, or 0 when they did not move together. */
export function rowsMoved(before: readonly string[], after: readonly string[], first: number, count: number): number {
  const at = new Map(after.map((key, index) => [key, index]));
  let previous: number | null = null;
  for (let index = first; index < Math.min(before.length, first + count); index += 1) {
    const now = at.get(before[index]);
    if (now === undefined) continue;
    // A single row can move by itself, for example when it is sorted anew after an edit. Two next to each other tell.
    if (now - index === previous) return previous;
    previous = now - index;
  }
  return 0;
}

/**
 * Keeps the rows in view in place when a sync adds or removes rows above them,
 * and shows them again when the reader comes back from another view. At the top
 * of the list nothing is held, so new rows show there.
 *
 * `viewKey` is what the reader chose, such as the sort order and folded groups:
 * rows that move because of that are not followed. `list` names the list among
 * all lists of the app.
 */
export function useHoldRows<Row>(
  scroller: HTMLElement | null,
  { list, rows, keyOf, rowHeight, viewKey }: {
    list: string; rows: readonly Row[]; keyOf: (row: Row) => string; rowHeight: number; viewKey: string;
  },
): void {
  const shown = useRef({ scroller, rows, viewKey, list, keyOf });
  const lastTop = useRef(0);
  // The scroll area whose place was put back. Before that there is no place to keep either.
  const placed = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!scroller) return;
    const note = () => { lastTop.current = scroller.scrollTop; };
    note();
    scroller.addEventListener("scroll", note, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", note);
      if (placed.current !== scroller) return;
      placed.current = null;
      const { rows, list, keyOf } = shown.current;
      const top = lastTop.current;
      const row = rows[Math.floor(top / rowHeight)];
      keepListPlace(list, { scrolled: top >= rowHeight && row !== undefined ? { key: keyOf(row), offset: top % rowHeight, top } : undefined });
    };
  }, [scroller, rowHeight]);

  // Before the paint, or the rows show at another place for a frame first.
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = { scroller, rows, viewKey, list, keyOf };
    if (!scroller) return;
    if (placed.current !== scroller) {
      if (!rows.length) return;
      placed.current = scroller;
      const { scrolled } = listPlace(list);
      if (!scrolled) return;
      const index = rows.findIndex((row) => keyOf(row) === scrolled.key);
      scroller.scrollTop = index < 0 ? scrolled.top : index * rowHeight + scrolled.offset;
      lastTop.current = scroller.scrollTop;
      return;
    }
    if (before.rows === rows || before.scroller !== scroller || before.viewKey !== viewKey) return;
    // A list that got shorter can have been scrolled up by the browser already.
    const clamped = scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1;
    const top = clamped ? Math.max(scroller.scrollTop, lastTop.current) : scroller.scrollTop;
    if (top < rowHeight) return;
    const count = Math.ceil(scroller.clientHeight / rowHeight);
    const moved = rowsMoved(before.rows.map(keyOf), rows.map(keyOf), Math.floor(top / rowHeight), count);
    if (moved) {
      scroller.scrollTop = top + moved * rowHeight;
      lastTop.current = scroller.scrollTop;
    }
  });
}
