/**
 * Lightweight local windowing for large diffs (> VIRTUALIZE_THRESHOLD rows)
 * so multi-thousand-line files stay responsive without external virtualizer
 * dependencies. Smaller files render all rows directly.
 */
export const VIRTUALIZE_THRESHOLD = 400;
export const ESTIMATED_ROW_HEIGHT = 18;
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
): RowWindow {
  if (totalRows <= VIRTUALIZE_THRESHOLD) {
    return { start: 0, end: totalRows, topPadding: 0, bottomPadding: 0 };
  }
  const visibleStart = Math.min(totalRows - 1, Math.floor(scrollTop / ESTIMATED_ROW_HEIGHT));
  const visibleCount = Math.max(20, Math.ceil(viewportHeight / ESTIMATED_ROW_HEIGHT));
  let start = Math.max(0, visibleStart - OVERSCAN_ROWS);
  let end = Math.min(totalRows, visibleStart + visibleCount + OVERSCAN_ROWS);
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
    topPadding: start * ESTIMATED_ROW_HEIGHT,
    bottomPadding: Math.max(0, (totalRows - end) * ESTIMATED_ROW_HEIGHT),
  };
}
