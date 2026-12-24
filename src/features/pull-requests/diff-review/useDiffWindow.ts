import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { computeRowWindow, hasSelection, KEEP_ALL_MAX, OVERSCAN_ROWS, RowHeights, VIRTUALIZE_THRESHOLD } from "./diffWindow";
import { DIFF_JUMPED } from "./useDiffPosition";

// Measured heights by file, so one drawn again (J / K, or scrolled back to on
// the page of all files) takes exactly the space it had.
const cache = new WeakMap<object, { layout: string; heights: RowHeights }>();

/** The keys of the rows somebody is writing in. */
function editedRows(root: HTMLElement | null): string[] {
  const rows = [...(root?.querySelectorAll("textarea") ?? [])].map((box) => box.closest<HTMLElement>("[data-row-key]")?.dataset.rowKey);
  return [...new Set(rows.filter((key) => key != null))];
}

export function useDiffWindow(
  container: RefObject<HTMLDivElement | null> | undefined,
  lines: object,
  count: number,
  layout: string,
  jumpKey: string,
  locateCursor: () => number,
  /** The index a row's `data-row-key` has now; -1 when it is gone. */
  locateRow: (key: string) => number,
  /** The rows hold comments or a comment box, whose state would be lost with them. */
  hasComments = false,
) {
  const rootRef = useRef<HTMLDivElement>(null);
  const heights = useMemo(() => {
    if (count <= VIRTUALIZE_THRESHOLD) return;
    const saved = cache.get(lines);
    if (saved?.layout === layout && saved.heights.count === count) return saved.heights;
    return new RowHeights(count);
  }, [lines, count, layout]);
  useLayoutEffect(() => {
    if (heights) cache.set(lines, { layout, heights });
  }, [lines, heights, layout]);
  const [viewport, setViewport] = useState({ top: 0, height: 800, jumpKey: "" });
  // Merely becoming the active file during manual scrolling must keep the current rows.
  const pinned = heights && viewport.jumpKey !== "passive" && viewport.jumpKey !== jumpKey ? locateCursor() : null;
  const keepAll = !!heights && count <= KEEP_ALL_MAX && (hasComments || (!!rootRef.current && hasSelection(rootRef.current)));
  const slice = useMemo(
    () => (keepAll ? { start: 0, end: count, topPadding: 0, bottomPadding: 0 } : computeRowWindow(count, viewport.top, viewport.height, pinned, heights)),
    [keepAll, count, viewport, pinned, heights],
  );
  // These stay drawn wherever the reader scrolls to: a draft keeps its caret, and typing still reaches it.
  const kept = !heights || keepAll ? [] : editedRows(rootRef.current).map(locateRow)
    .filter((row) => row >= 0 && (row < slice.start || row >= slice.end)).sort((a, b) => a - b);
  /** The space the rows from one index up to another take while they are not drawn. */
  const space = (from: number, to: number) => {
    if (from === 0 && to === slice.start) return slice.topPadding;
    if (from === slice.end && to === count) return slice.bottomPadding;
    return heights ? heights.top(to) - heights.top(from) : 0;
  };
  const current = useRef(slice);
  const atEnd = useRef(false);
  const anchor = useRef<{ row: HTMLElement; top: number } | null>(null);

  useLayoutEffect(() => {
    current.current = slice;
    const root = rootRef.current;
    const pane = container?.current;
    if (!heights || !root || !pane) return;
    const rows = [...root.querySelectorAll<HTMLElement>(":scope > [data-window-row]")];
    const measure = () => {
      const sizes = rows.map(row => row.getBoundingClientRect().height);
      if (sizes.every(size => size > 0)) heights.measure(slice.start, sizes);
    };
    measure();
    // A scrollbar jump to the end can replace estimates with much taller rows.
    if (atEnd.current && slice.end === count && pinned == null) pane.scrollTop = pane.scrollHeight;
    atEnd.current = false;
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    for (const row of rows) observer.observe(row);
    return () => observer.disconnect();
  }, [container, heights, slice.start, slice.end, count, pinned]);

  // Rows drawn for the first time above the view are rarely as tall as estimated.
  // The browser's own scroll anchoring misses that while the reader is scrolling.
  useLayoutEffect(() => {
    const pane = container?.current;
    const held = anchor.current;
    anchor.current = null;
    if (!pane || !held?.row.isConnected) return;
    const moved = held.row.getBoundingClientRect().top - held.top;
    if (Math.abs(moved) < 1) return;
    pane.scrollTop += moved;
    held.row.dispatchEvent(new Event(DIFF_JUMPED, { bubbles: true }));
  }, [container, viewport]);

  useEffect(() => {
    const pane = container?.current;
    const root = rootRef.current;
    if (!heights || !pane || !root) return;
    const update = (force: boolean) => {
      const top = Math.max(0, pane.getBoundingClientRect().top - root.getBoundingClientRect().top);
      const height = pane.clientHeight || 800;
      const { start, end } = current.current;
      // Keep the existing DOM while both edges still have a buffer.
      const margin = OVERSCAN_ROWS / 2;
      if (!force && (start === 0 || heights.rowAt(top) >= start + margin)
        && (end === count || heights.rowAt(top + height) < end - margin)) return;
      atEnd.current = !force && pane.scrollTop + height >= pane.scrollHeight - 1;
      const next = { top, height, jumpKey };
      const view = pane.getBoundingClientRect();
      const row = force ? undefined : [...root.querySelectorAll<HTMLElement>(":scope > [data-window-row]")].find((el) => el.getBoundingClientRect().bottom > view.top);
      const rowTop = row?.getBoundingClientRect().top ?? Infinity;
      // A jump, or a file outside the view: the browser keeps the place by itself.
      if (!row || rowTop >= view.bottom) return setViewport(next);
      anchor.current = atEnd.current ? null : { row, top: rowTop };
      // Drawn before the next scroll step, or the place just noted would be out of date.
      flushSync(() => setViewport(next));
    };
    // Parent layout effects have now scrolled to the requested line.
    update(true);
    const scroll = () => update(false);
    pane.addEventListener("scroll", scroll, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scroll);
    observer?.observe(pane);
    return () => {
      pane.removeEventListener("scroll", scroll);
      observer?.disconnect();
    };
  }, [container, heights, count, jumpKey]);

  return { rootRef, slice, kept, space, virtual: !!heights };
}
