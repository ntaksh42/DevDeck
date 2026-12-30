import { useVirtualRowWindow } from "@/lib/useGridVirtualizer";
import { useHoldRows } from "@/lib/useHoldRows";
import type { InboxLayout } from "./inboxColumns";
import {
  inboxDisplayRowKey,
  type InboxDisplayRow,
  type InboxSectionKey,
} from "./inboxGrouping";
import { INBOX_ROW_HEIGHT, InboxRow, type InboxRowHandlers } from "./InboxRow";
import { InboxSectionHeader } from "./InboxSectionHeader";
import type { InboxTab } from "./inboxPresentation";

const OVERSCAN = 8;

/** The virtualized rows (including collapsible kind headers). Scrolling re-renders this component only. */
export function InboxRows({
  scroller,
  displayRows,
  collapsed,
  onToggleSection,
  tab,
  list,
  viewKey,
  layout,
  selectedIndex,
  checkedIds,
  minuteTick,
  ...handlers
}: InboxRowHandlers & {
  scroller: HTMLElement | null;
  displayRows: InboxDisplayRow[];
  collapsed: ReadonlySet<InboxSectionKey>;
  onToggleSection: (key: InboxSectionKey) => void;
  tab: InboxTab;
  list: string;
  /** The sort order, grouping mode and what else the reader chose for the list. */
  viewKey: string;
  layout: InboxLayout;
  selectedIndex: number;
  checkedIds: ReadonlySet<number>;
  minuteTick: number;
}) {
  const { firstRow, lastRow, topPadding, bottomPadding, totalHeight } = useVirtualRowWindow(scroller, {
    rowCount: displayRows.length,
    rowHeight: INBOX_ROW_HEIGHT,
    overscan: OVERSCAN,
  });
  useHoldRows(scroller, { list, rows: displayRows, keyOf: inboxDisplayRowKey, rowHeight: INBOX_ROW_HEIGHT, viewKey });
  return (
    <div style={{ minHeight: totalHeight }}>
      {topPadding > 0 ? <div style={{ height: topPadding }} /> : null}
      {displayRows.slice(firstRow, lastRow).map((row) => {
        if (row.kind === "header") {
          return (
            <InboxSectionHeader
              key={`header:${row.key}`}
              sectionKey={row.key}
              label={row.label}
              count={row.count}
              collapsed={collapsed.has(row.key)}
              preview={row.preview}
              onToggle={onToggleSection}
            />
          );
        }
        return (
          <InboxRow
            key={row.entry.id}
            rowIndex={row.entryIndex}
            item={row.entry}
            tab={tab}
            layout={layout}
            domId={`inbox-row-${row.entry.id}`}
            selected={row.entryIndex === selectedIndex}
            checked={checkedIds.has(row.entry.id)}
            minuteTick={minuteTick}
            {...handlers}
          />
        );
      })}
      {bottomPadding > 0 ? <div style={{ height: bottomPadding }} /> : null}
    </div>
  );
}
