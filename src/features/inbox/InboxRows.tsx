import { useVirtualRowWindow } from "@/lib/useGridVirtualizer";
import type { InboxLayout } from "./inboxColumns";
import { INBOX_ROW_HEIGHT, InboxRow, type InboxRowHandlers } from "./InboxRow";
import type { InboxEntry, InboxTab } from "./inboxPresentation";

const OVERSCAN = 8;

/** The virtualized rows. Scrolling re-renders this component only. */
export function InboxRows({
  scroller, entries, tab, layout, selectedIndex, checkedIds, minuteTick, ...handlers
}: InboxRowHandlers & {
  scroller: HTMLElement | null;
  entries: InboxEntry[];
  tab: InboxTab;
  layout: InboxLayout;
  selectedIndex: number;
  checkedIds: ReadonlySet<number>;
  minuteTick: number;
}) {
  const { firstRow, lastRow, topPadding, bottomPadding, totalHeight } = useVirtualRowWindow(scroller, {
    rowCount: entries.length,
    rowHeight: INBOX_ROW_HEIGHT,
    overscan: OVERSCAN,
  });
  return (
    <div style={{ minHeight: totalHeight }}>
      {topPadding > 0 ? <div style={{ height: topPadding }} /> : null}
      {entries.slice(firstRow, lastRow).map((entry, offset) => {
        const rowIndex = firstRow + offset;
        return (
          <InboxRow
            key={entry.id}
            rowIndex={rowIndex}
            item={entry}
            tab={tab}
            layout={layout}
            domId={`inbox-row-${entry.id}`}
            selected={rowIndex === selectedIndex}
            checked={checkedIds.has(entry.id)}
            minuteTick={minuteTick}
            {...handlers}
          />
        );
      })}
      {bottomPadding > 0 ? <div style={{ height: bottomPadding }} /> : null}
    </div>
  );
}
