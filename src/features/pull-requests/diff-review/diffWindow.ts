/**
 * Lightweight local windowing for large diffs (> VIRTUALIZE_THRESHOLD rows)
 * so files of a few hundred lines and more open and scroll quickly without external virtualizer
 * dependencies. Smaller files render all rows directly.
 */
export const VIRTUALIZE_THRESHOLD = 200;
/** Up to this many rows all stay drawn while a comment, a comment box or selected code would be lost with them. */
export const KEEP_ALL_MAX = 400;
export const ESTIMATED_ROW_HEIGHT = 16;
/** Rows drawn beyond each edge: at least this many, and more in a tall pane. Each new one costs time to lay out and measure. */
export const OVERSCAN_ROWS = 48;
/** Rows drawn already stay this far beyond an edge, which costs little: a selection, the focus or an opened comment is lost with its row. */
export const MAX_OVERSCAN_ROWS = 100;
/** With fewer rows than this left beyond an edge it is filled up again: few rows at a time, so no frame waits for many. */
export const REFILL_ROWS = 32;
/** With fewer rows than this left beyond an edge, new ones are drawn at once instead of when there is time. */
export const URGENT_ROWS = 16;

/**
 * How much larger `getBoundingClientRect` reports `el` than `scrollTop` and
 * the heights in a style count it: the UI scale in Settings is a CSS zoom.
 */
export function zoomOf(el: Element): number {
  return (el as Element & { currentCSSZoom?: number }).currentCSSZoom || 1;
}

/**
 * The first of `els`, which follow each other down the page, that reaches below
 * `edge`. Reading the place of every one on every scroll event held up long pages.
 */
export function indexBelow(els: ArrayLike<Element>, edge: number): number {
  let from = 0;
  let to = els.length;
  while (from < to) {
    const middle = (from + to) >> 1;
    if (els[middle].getBoundingClientRect().bottom > edge) to = middle;
    else from = middle + 1;
  }
  return from;
}

/** Whether some of the text in `el` is selected. */
export function hasSelection(el: Node): boolean {
  const selection = window.getSelection();
  return !!selection && !selection.isCollapsed && selection.containsNode(el, true);
}

export type RowWindow = {
  start: number;
  end: number;
  topPadding: number;
  bottomPadding: number;
};

const rowsInView = (viewportHeight: number, rowHeight = ESTIMATED_ROW_HEIGHT) =>
  Math.max(20, Math.ceil(viewportHeight / rowHeight));

/** Ahead of `holdsRow`, which moves the whole window when the cursor gets within half a view of its edge. */
export const refillRows = (viewportHeight: number, rowHeight?: number) =>
  Math.min(MAX_OVERSCAN_ROWS - URGENT_ROWS, Math.max(REFILL_ROWS, Math.floor(rowsInView(viewportHeight, rowHeight) / 2) + 10));

/** Few rows at a time are quicker to draw than one view: more of them made fast scrolling stop for longer. */
export const overscanRows = (viewportHeight: number, rowHeight?: number) =>
  Math.max(OVERSCAN_ROWS, refillRows(viewportHeight, rowHeight) + URGENT_ROWS);

/** Whether a row is drawn with others around it: one near the edge would be scrolled to with nothing drawn above or below it yet. */
export function holdsRow({ start, end }: { start: number; end: number }, row: number, totalRows: number, viewportHeight: number, rowHeight = ESTIMATED_ROW_HEIGHT): boolean {
  const buffer = Math.min(Math.floor(rowsInView(viewportHeight, rowHeight) / 2), overscanRows(viewportHeight, rowHeight) - URGENT_ROWS);
  return (start === 0 || row >= start + buffer) && (end >= totalRows || row < end - buffer);
}

export function computeRowWindow(
  totalRows: number,
  scrollTop: number,
  viewportHeight: number,
  pinnedIndex: number | null,
  heights?: RowHeights,
  rowHeight = heights?.estimatedRowHeight ?? ESTIMATED_ROW_HEIGHT,
  /** The rows drawn now. */
  drawn?: { start: number; end: number },
): RowWindow {
  if (totalRows <= VIRTUALIZE_THRESHOLD) {
    return { start: 0, end: totalRows, topPadding: 0, bottomPadding: 0 };
  }
  const visibleStart = heights?.rowAt(scrollTop) ?? Math.min(totalRows - 1, Math.floor(scrollTop / rowHeight));
  const visibleCount = rowsInView(viewportHeight, rowHeight);
  const overscan = overscanRows(viewportHeight, rowHeight);
  let from = visibleStart;
  const last = heights?.rowAt(scrollTop + viewportHeight) ?? visibleStart;
  let to = Math.max(last + 1, visibleStart + visibleCount);
  let start = Math.max(0, from - overscan);
  let end = Math.min(totalRows, to + overscan);
  if (pinnedIndex != null && pinnedIndex >= 0 && pinnedIndex < totalRows) {
    const half = Math.floor(visibleCount / 2);
    if (!holdsRow({ start, end }, pinnedIndex, totalRows, viewportHeight, rowHeight)) {
      from = pinnedIndex - half;
      to = pinnedIndex + (visibleCount - half);
      start = Math.max(0, from - overscan);
      end = Math.min(totalRows, to + overscan);
    }
  }
  // Only rows that follow on from the new ones: there is one stretch of them.
  if (drawn && drawn.start <= end && drawn.end >= start) {
    start = Math.min(start, Math.max(drawn.start, from - MAX_OVERSCAN_ROWS));
    end = Math.max(end, Math.min(drawn.end, to + MAX_OVERSCAN_ROWS, totalRows));
  }
  return {
    start,
    end,
    topPadding: heights?.top(start) ?? start * rowHeight,
    bottomPadding: heights ? heights.top(totalRows) - heights.top(end) : Math.max(0, (totalRows - end) * rowHeight),
  };
}

/** Offsets include the complete row (both halves, threads and gap controls).
 * Only unseen rows still use the initial estimate. */
export class RowHeights {
  // Fenwick tree of deviations from the initial estimate. Resizing one row
  // updates only its ancestors, even near the top of a very large file.
  private readonly deltas: Float64Array;

  constructor(readonly count: number, readonly estimatedRowHeight = ESTIMATED_ROW_HEIGHT) {
    this.deltas = new Float64Array(count + 1);
  }

  top(index: number) {
    let height = index * this.estimatedRowHeight;
    for (let i = index; i > 0; i -= i & -i) height += this.deltas[i];
    return height;
  }

  rowAt(y: number) {
    let row = 0;
    let top = 0;
    for (let step = 2 ** Math.floor(Math.log2(this.count)); step > 0; step >>= 1) {
      const next = row + step;
      if (next >= this.count) continue;
      const bottom = top + step * this.estimatedRowHeight + this.deltas[next];
      if (bottom <= y) {
        row = next;
        top = bottom;
      }
    }
    return row;
  }

  measure(start: number, heights: number[]) {
    let top = this.top(start);
    for (let i = 0; i < heights.length; i++) {
      const end = start + i + 1;
      top += heights[i];
      const delta = top - this.top(end);
      if (!delta) continue;
      for (let j = end; j <= this.count; j += j & -j) this.deltas[j] += delta;
    }
  }
}
