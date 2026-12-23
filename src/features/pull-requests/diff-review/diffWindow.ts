/**
 * Lightweight local windowing for large diffs (> VIRTUALIZE_THRESHOLD rows)
 * so files of a few hundred lines and more open and scroll quickly without external virtualizer
 * dependencies. Smaller files render all rows directly.
 */
export const VIRTUALIZE_THRESHOLD = 200;
/** Up to this many rows all stay drawn while a comment, a comment box or selected code would be lost with them. */
export const KEEP_ALL_MAX = 400;
export const ESTIMATED_ROW_HEIGHT = 16;
export const OVERSCAN_ROWS = 40;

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

export function computeRowWindow(
  totalRows: number,
  scrollTop: number,
  viewportHeight: number,
  pinnedIndex: number | null,
  heights?: RowHeights,
): RowWindow {
  if (totalRows <= VIRTUALIZE_THRESHOLD) {
    return { start: 0, end: totalRows, topPadding: 0, bottomPadding: 0 };
  }
  const visibleStart = heights?.rowAt(scrollTop) ?? Math.min(totalRows - 1, Math.floor(scrollTop / ESTIMATED_ROW_HEIGHT));
  const visibleCount = Math.max(20, Math.ceil(viewportHeight / ESTIMATED_ROW_HEIGHT));
  let start = Math.max(0, visibleStart - OVERSCAN_ROWS);
  const last = heights?.rowAt(scrollTop + viewportHeight) ?? visibleStart;
  let end = Math.min(totalRows, Math.max(last + 1, visibleStart + visibleCount) + OVERSCAN_ROWS);
  if (pinnedIndex != null && pinnedIndex >= 0 && pinnedIndex < totalRows) {
    const half = Math.floor(visibleCount / 2);
    // A row near the edge would be scrolled to with nothing drawn above or below it yet.
    const buffer = Math.min(half, OVERSCAN_ROWS);
    if ((start > 0 && pinnedIndex < start + buffer) || (end < totalRows && pinnedIndex >= end - buffer)) {
      start = Math.max(0, pinnedIndex - half - OVERSCAN_ROWS);
      end = Math.min(totalRows, pinnedIndex + (visibleCount - half) + OVERSCAN_ROWS);
    }
  }
  return {
    start,
    end,
    topPadding: heights?.top(start) ?? start * ESTIMATED_ROW_HEIGHT,
    bottomPadding: heights ? heights.top(totalRows) - heights.top(end) : Math.max(0, (totalRows - end) * ESTIMATED_ROW_HEIGHT),
  };
}

/** Offsets include the complete row (both halves, threads and gap controls).
 * Only unseen rows still use the initial estimate. */
export class RowHeights {
  // Fenwick tree of deviations from the initial estimate. Resizing one row
  // updates only its ancestors, even near the top of a very large file.
  private readonly deltas: Float64Array;

  constructor(readonly count: number) {
    this.deltas = new Float64Array(count + 1);
  }

  top(index: number) {
    let height = index * ESTIMATED_ROW_HEIGHT;
    for (let i = index; i > 0; i -= i & -i) height += this.deltas[i];
    return height;
  }

  rowAt(y: number) {
    let row = 0;
    let top = 0;
    for (let step = 2 ** Math.floor(Math.log2(this.count)); step > 0; step >>= 1) {
      const next = row + step;
      if (next >= this.count) continue;
      const bottom = top + step * ESTIMATED_ROW_HEIGHT + this.deltas[next];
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
