import { useVirtualRowWindow } from "@/lib/useGridVirtualizer";
import { INBOX_ROW_HEIGHT, InboxRow, type InboxRowHandlers } from "./InboxRow";
import type { InboxEntry, InboxTab } from "./inboxPresentation";

const OVERSCAN = 8;

/**
 * The virtualized rows, with room kept below the open one for its details.
 * The selected row stays mounted when scrolled away, so reading long details
 * does not drop the keyboard focus it holds.
 */
export function InboxRows({
  scroller, entries, tab, selectedIndex, detailHeight, checkedIds, minuteTick, ...handlers
}: InboxRowHandlers & {
  scroller: HTMLElement | null;
  entries: InboxEntry[];
  tab: InboxTab;
  selectedIndex: number;
  /** 0 while the selected row is closed. */
  detailHeight: number;
  checkedIds: ReadonlySet<number>;
  minuteTick: number;
}) {
  const { firstRow, lastRow, totalHeight } = useVirtualRowWindow(scroller, {
    rowCount: entries.length,
    rowHeight: INBOX_ROW_HEIGHT,
    overscan: OVERSCAN,
    gap: { afterRow: selectedIndex, height: detailHeight },
  });

  const drawn = Array.from({ length: Math.max(0, lastRow - firstRow) }, (_, offset) => firstRow + offset);
  if (selectedIndex < firstRow) drawn.unshift(selectedIndex);
  else if (selectedIndex >= lastRow && selectedIndex < entries.length) drawn.push(selectedIndex);

  const children = [];
  let next = 0;
  for (const rowIndex of drawn) {
    if (rowIndex > next) {
      children.push(<div key={`space-${next === 0 ? "top" : "middle"}`} style={{ height: (rowIndex - next) * INBOX_ROW_HEIGHT }} />);
    }
    const entry = entries[rowIndex];
    const selected = rowIndex === selectedIndex;
    children.push(
      <InboxRow
        key={entry.id}
        rowIndex={rowIndex}
        item={entry}
        tab={tab}
        domId={`inbox-row-${entry.id}`}
        selected={selected}
        open={selected && detailHeight > 0}
        checked={checkedIds.has(entry.id)}
        minuteTick={minuteTick}
        {...handlers}
      />,
    );
    if (selected && detailHeight > 0) children.push(<div key="detail" style={{ height: detailHeight }} />);
    next = rowIndex + 1;
  }
  if (next < entries.length) {
    children.push(<div key="space-bottom" style={{ height: (entries.length - next) * INBOX_ROW_HEIGHT }} />);
  }
  return <div style={{ minHeight: totalHeight }}>{children}</div>;
}
