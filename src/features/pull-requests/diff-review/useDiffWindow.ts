import { startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { computeRowWindow, hasSelection, holdsRow, indexBelow, KEEP_ALL_MAX, REFILL_ROWS, RowHeights, URGENT_ROWS, VIRTUALIZE_THRESHOLD, zoomOf } from "./diffWindow";
import { DIFF_ROWS_HELD } from "./useDiffPosition";

// Measured heights by file, so one drawn again (J / K, or scrolled back to on
// the page of all files) takes exactly the space it had.
const cache = new WeakMap<object, { layout: string; heights: RowHeights }>();

/** The row at the top of the view, and how far into it the view starts. */
type Place = { row: number; within: number; scrollTop: number };
// Where each file was left. The same `scrollTop` is another row once more rows above it were measured.
const places = new WeakMap<RowHeights, Place>();

/** How far below the start of the rows the view starts; negative while it starts above them. */
const topIn = (pane: HTMLElement, root: HTMLElement) =>
  (pane.getBoundingClientRect().top - root.getBoundingClientRect().top) / zoomOf(pane);

function notePlace(heights: RowHeights, pane: HTMLElement, root: HTMLElement): void {
  // The page of all files has one place for all of them, which `useHoldPlace` keeps.
  if (root.closest("[data-diff-section]")) return;
  const top = topIn(pane, root);
  // Still at the comments above the rows: `scrollTop` alone is the place.
  if (top < 0) return void places.delete(heights);
  const row = heights.rowAt(top);
  places.set(heights, { row, within: top - heights.top(row), scrollTop: pane.scrollTop });
}

/** The keys of the rows somebody is writing in. */
function editedRows(root: HTMLElement | null): string[] {
  const rows = [...(root?.querySelectorAll("textarea") ?? [])].map((box) => box.closest<HTMLElement>("[data-row-key]")?.dataset.rowKey);
  return [...new Set(rows.filter((key) => key != null))];
}

function measureRow(heights: RowHeights, row: HTMLElement): void {
  const height = row.getBoundingClientRect().height / zoomOf(row);
  if (height > 0) heights.measure(Number(row.dataset.windowRow), [height]);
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
  rowHeight?: number,
) {
  const rootRef = useRef<HTMLDivElement>(null);
  const heights = useMemo(() => {
    if (count <= VIRTUALIZE_THRESHOLD) return;
    const saved = cache.get(lines);
    if (saved?.layout === layout && saved.heights.count === count) return saved.heights;
    return new RowHeights(count, rowHeight);
  }, [lines, count, layout, rowHeight]);
  useLayoutEffect(() => {
    if (heights) cache.set(lines, { layout, heights });
  }, [lines, heights, layout]);
  const [viewport, setViewport] = useState({ top: 0, height: 800, jumpKey: "" });
  /** The key the file became the live one with: until it changes, the reader only scrolled here. */
  const entered = useRef<string | null>(null);
  entered.current = jumpKey === "passive" ? null : entered.current ?? jumpKey;
  // Merely becoming the active file during manual scrolling must keep the current rows.
  const scrolledHere = viewport.jumpKey === "passive" && entered.current === jumpKey;
  const pinned = heights && jumpKey !== "passive" && viewport.jumpKey !== jumpKey && !scrolledHere ? locateCursor() : null;
  const keepAll = !!heights && count <= KEEP_ALL_MAX && (hasComments || (!!rootRef.current && hasSelection(rootRef.current)));
  const scrolled = useMemo(() => computeRowWindow(count, viewport.top, viewport.height, null, heights, rowHeight), [count, viewport, heights, rowHeight]);
  const slice = useMemo(() => {
    if (keepAll) return { start: 0, end: count, topPadding: 0, bottomPadding: 0 };
    // Checked against the rows drawn now: heights measured since would move the window.
    if (pinned == null || pinned < 0 || holdsRow(scrolled, pinned, count, viewport.height, rowHeight)) return scrolled;
    return computeRowWindow(count, viewport.top, viewport.height, pinned, heights, rowHeight);
  }, [keepAll, count, viewport, pinned, heights, scrolled, rowHeight]);
  /** The view is read anew after a move to rows that were not drawn, when the file becomes the live one or stops being it, and while all rows are drawn. */
  const follow = useRef(false);
  follow.current = slice !== scrolled || (viewport.jumpKey === "passive") !== (jumpKey === "passive");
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
  /** The line being read and its place in the file, which neither scrolling nor other files growing changes. */
  const anchor = useRef<{ row: HTMLElement; top: number } | null>(null);
  /** Where a file shown again was left, until the rows there are drawn. */
  const reopened = useRef<Place | null>(null);
  /** Turns the browser's own scroll anchoring on again: both making up for the same rows moves the text twice. */
  const release = useRef<(() => void) | null>(null);
  /** The width the lines were last wrapped for. */
  const width = useRef<number | null>(null);
  /** Rows a pending transition would keep if it finished now. */
  const drawing = useRef<typeof slice | null>(null);
  /** The file and layout the view was last read for. */
  const shownFor = useRef<RowHeights | undefined>(undefined);
  const watched = useRef<{ observer: ResizeObserver | null; rows: Set<HTMLElement> } | null>(null);

  useLayoutEffect(() => {
    if (!heights) return;
    const measure = (entries: ResizeObserverEntry[]) => {
      for (const { target } of entries) measureRow(heights, target as HTMLElement);
    };
    const own = { observer: typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure), rows: new Set<HTMLElement>() };
    watched.current = own;
    return () => {
      own.observer?.disconnect();
      watched.current = null;
    };
  }, [heights]);

  useLayoutEffect(() => {
    current.current = slice;
    const root = rootRef.current;
    const pane = container?.current;
    const own = watched.current;
    if (!heights || !root || !pane || !own) return;
    // Only the rows that came or went: the others are watched already.
    const rows = new Set(root.querySelectorAll<HTMLElement>(":scope > [data-window-row]"));
    for (const row of own.rows) if (!rows.has(row)) own.observer?.unobserve(row);
    for (const row of rows) {
      if (own.rows.has(row)) continue;
      measureRow(heights, row);
      own.observer?.observe(row);
    }
    own.rows = rows;
    // A scrollbar jump to the end can replace estimates with much taller rows.
    if (atEnd.current && slice.end === count && pinned == null) pane.scrollTop = pane.scrollHeight;
    atEnd.current = false;
  }, [container, heights, slice.start, slice.end, count, pinned]);

  // A file drawn on the page of all files can be entered at its end: without
  // this its first rows are painted, and an empty space where the reader is.
  const passive = jumpKey === "passive";
  useLayoutEffect(() => {
    const pane = container?.current;
    const root = rootRef.current;
    if (!passive || !heights || !pane || !root) return;
    const top = Math.max(0, topIn(pane, root));
    const height = pane.clientHeight || 800;
    const { start, end } = current.current;
    if (heights.rowAt(top) < start || heights.rowAt(top + height) >= end) setViewport({ top, height, jumpKey: "passive" });
  }, [container, heights, passive]);

  // Writing scrollTop cancels an in-flight smooth scroll. In a single file we
  // can instead offset the rows until the gesture ends. topIn still measures
  // from the shifted root, so the next window uses the actual visible rows.
  const offsetRows = useRef<((delta: number) => void) | null>(null);
  useLayoutEffect(() => {
    const pane = container?.current;
    const root = rootRef.current;
    if (!heights || !pane || !root || root.closest("[data-diff-section]")) return;
    let offset = 0;
    let scrolling = false;
    const hasScrollEnd = "onscrollend" in pane;
    let timer = 0;
    const settle = () => {
      scrolling = false;
      if (!offset) return;
      const anchorStyle = pane.style.overflowAnchor;
      pane.style.overflowAnchor = "none";
      // Home or dragging to the start must still reach the first line.
      const top = pane.scrollTop === 0 ? 0 : pane.scrollTop + offset;
      root.style.marginTop = "";
      offset = 0;
      pane.scrollTop = top;
      pane.style.overflowAnchor = anchorStyle;
      notePlace(heights, pane, root);
    };
    const onScroll = () => {
      scrolling = true;
      if (pane.scrollTop === 0) return settle();
      // A slow frame can outlast the timer while the compositor is still
      // scrolling. Only use the timeout on engines without scrollend.
      if (!hasScrollEnd) {
        window.clearTimeout(timer);
        timer = window.setTimeout(settle, 180);
      }
    };
    offsetRows.current = (delta) => {
      offset += delta;
      root.style.marginTop = offset ? `${-offset}px` : "";
      // A deferred React render can finish after the last scroll event.
      if (!scrolling) settle();
    };
    pane.addEventListener("scroll", onScroll, { passive: true });
    pane.addEventListener("scrollend", settle);
    return () => {
      pane.removeEventListener("scroll", onScroll);
      pane.removeEventListener("scrollend", settle);
      window.clearTimeout(timer);
      root.style.marginTop = "";
      offsetRows.current = null;
    };
  }, [container, heights]);

  // Rows drawn for the first time above the view are rarely as tall as estimated.
  // The browser's own scroll anchoring misses that while the reader is scrolling.
  useLayoutEffect(() => {
    drawing.current = null;
    const pane = container?.current;
    const held = anchor.current;
    anchor.current = null;
    const root = rootRef.current;
    if (pane && root && held?.row.isConnected) {
      const moved = (held.row.getBoundingClientRect().top - root.getBoundingClientRect().top - held.top) / zoomOf(pane);
      if (Math.abs(moved) >= 1 && offsetRows.current) {
        offsetRows.current(moved);
      } else if (Math.abs(moved) >= 1) {
        const from = pane.scrollTop;
        pane.scrollTop += moved;
        held.row.dispatchEvent(new CustomEvent(DIFF_ROWS_HELD, { bubbles: true, detail: pane.scrollTop - from }));
      }
    }
    const back = reopened.current;
    reopened.current = null;
    if (pane && root && shownFor.current) {
      const moved = back ? shownFor.current.top(back.row) + back.within - topIn(pane, root) : 0;
      if (Math.abs(moved) >= 1) pane.scrollTop += moved;
      notePlace(shownFor.current, pane, root);
    }
    release.current?.();
  }, [container, viewport]);

  useEffect(() => () => release.current?.(), []);

  useEffect(() => {
    const pane = container?.current;
    const root = rootRef.current;
    if (!heights || !pane || !root) return;
    drawing.current = null;
    const forget = () => {
      anchor.current = null;
      release.current?.();
    };
    const update = (force: boolean, scrolling: boolean, left?: Place) => {
      const zoom = zoomOf(pane);
      const view = pane.getBoundingClientRect();
      const top = Math.max(0, view.top - root.getBoundingClientRect().top) / zoom;
      const height = pane.clientHeight || 800;
      const first = heights.rowAt(top);
      const last = heights.rowAt(top + height);
      const buffered = ({ start, end }: typeof slice, rows: number) =>
        (start === 0 || first >= start + rows) && (end === count || last < end - rows);
      // A reversal can leave the current rows in view but take them outside
      // the pending window. Supersede it before it unmounts those rows.
      const pending = drawing.current;
      const urgent = !buffered(current.current, URGENT_ROWS) || (pending && !buffered(pending, URGENT_ROWS));
      if (!force && !urgent && (pending || buffered(current.current, REFILL_ROWS))) return;
      // What was noted for rows still being drawn is out of date after a jump.
      forget();
      atEnd.current = !force && pane.scrollTop + height >= pane.scrollHeight - 1;
      reopened.current = left ?? null;
      const next = { top: left ? heights.top(left.row) + left.within : top, height, jumpKey };
      const rows = force ? [] : root.querySelectorAll<HTMLElement>(":scope > [data-window-row]");
      const row = rows[indexBelow(rows, view.top)];
      const rowTop = row?.getBoundingClientRect().top ?? Infinity;
      // A jump, or a file outside the view: the browser keeps the place by itself.
      if (!row || rowTop >= view.bottom) {
        const file = root.getBoundingClientRect();
        // Dragging the scroll bar would otherwise show a blank frame at every step.
        const inView = file.top < view.bottom && file.bottom > view.top;
        return scrolling && inView ? flushSync(() => setViewport(next)) : setViewport(next);
      }
      if (!atEnd.current) {
        anchor.current = { row, top: rowTop - root.getBoundingClientRect().top };
        // Before the rows change: the browser notes its own place as soon as they do.
        if (pane.style.overflowAnchor !== "none") {
          pane.style.overflowAnchor = "none";
          release.current = () => {
            pane.style.overflowAnchor = "";
            release.current = null;
          };
        }
      }
      // Rows about to be needed are drawn before the next scroll step. Others are
      // drawn in small parts, so the frames in between are not held up.
      if (urgent) return scrolling ? flushSync(() => setViewport(next)) : setViewport(next);
      drawing.current = computeRowWindow(count, top, height, null, heights);
      startTransition(() => setViewport(next));
    };
    // Parent layout effects have now scrolled to the requested line. A held arrow
    // key moves within the rows already drawn: those only follow the scrolling.
    const first = shownFor.current !== heights;
    shownFor.current = heights;
    const left = first ? places.get(heights) : undefined;
    // Not after a jump to another place.
    const back = left && left.scrollTop > 0 && Math.abs(left.scrollTop - pane.scrollTop) < 1 && !root.closest("[data-diff-section]");
    update(first || follow.current, false, back ? left : undefined);
    const scroll = () => {
      update(false, true);
      notePlace(heights, pane, root);
    };
    // Lines wrapped anew: the browser and `useHoldWidth` keep the place, and what was noted is out of date.
    width.current ??= pane.clientWidth;
    const resize = () => {
      const wrapped = pane.clientWidth !== width.current;
      width.current = pane.clientWidth;
      update(false, !wrapped);
      if (wrapped) forget();
    };
    pane.addEventListener("scroll", scroll, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    observer?.observe(pane);
    return () => {
      pane.removeEventListener("scroll", scroll);
      observer?.disconnect();
    };
  }, [container, heights, count, jumpKey]);

  return { rootRef, slice, kept, space, virtual: !!heights };
}
