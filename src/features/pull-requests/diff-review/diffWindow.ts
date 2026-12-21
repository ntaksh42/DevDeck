/**
 * Lightweight local windowing for large diffs (> VIRTUALIZE_THRESHOLD rows)
 * so multi-thousand-line files stay responsive without external virtualizer
 * dependencies. Smaller files render all rows directly.
 */
export const VIRTUALIZE_THRESHOLD = 400;
export const ESTIMATED_ROW_HEIGHT = 16;
export const OVERSCAN_ROWS = 40;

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
    if (pinnedIndex < start || pinnedIndex >= end) {
      const half = Math.floor(visibleCount / 2);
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
  private readonly offsets: Float64Array;

  constructor(readonly count: number) {
    this.offsets = Float64Array.from({ length: count + 1 }, (_, i) => i * ESTIMATED_ROW_HEIGHT);
  }

  top(index: number) {
    return this.offsets[index];
  }

  rowAt(y: number) {
    let lo = 0;
    let hi = this.count;
    while (lo + 1 < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (this.top(mid) <= y) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  measure(start: number, heights: number[]) {
    const end = start + heights.length;
    const previous = this.top(end);
    for (const [i, height] of heights.entries()) {
      this.offsets[start + i + 1] = this.top(start + i) + height;
    }
    const delta = this.top(end) - previous;
    if (delta) {
      for (let i = end + 1; i <= this.count; i++) this.offsets[i] += delta;
    }
  }
}
