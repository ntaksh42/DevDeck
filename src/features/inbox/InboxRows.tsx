import { useVirtualRowWindow } from "@/lib/useGridVirtualizer";
import { useHoldRows } from "@/lib/useHoldRows";
import type { InboxLayout } from "./inboxColumns";
import { rowIdOf, type InboxListRow } from "./inboxGroups";
import { INBOX_ROW_HEIGHT, InboxRow, type InboxRowHandlers } from "./InboxRow";
import type { InboxTab } from "./inboxPresentation";

const OVERSCAN = 8;
const rowKey = (row: InboxListRow) => (row.kind === "heading" ? `heading:${row.section.id}` : String(rowIdOf(row.entry)));

/** Looks like the group headings of My Reviews. */
function SectionHeading({ section, count }: Pick<Extract<InboxListRow, { kind: "heading" }>, "section" | "count">) {
  return (
    <div
      role="presentation"
      data-inbox-section={section.id}
      title={section.reason}
      style={{ height: INBOX_ROW_HEIGHT }}
      className={`flex items-center gap-1.5 border-b border-l-4 border-border bg-muted/60 px-2 text-xs font-semibold ${section.accent.bar}`}
    >
      <span className={section.accent.text}>{section.label}</span>
      <span className={`rounded-full px-1.5 text-2xs font-medium leading-4 tabular-nums ${section.accent.badge}`}>{count}</span>
    </div>
  );
}

/** The virtualized rows. Scrolling re-renders this component only. */
export function InboxRows({
  scroller, rows, tab, list, viewKey, layout, showNotes, selectedIndex, checkedIds, minuteTick, ...handlers
}: InboxRowHandlers & {
  scroller: HTMLElement | null;
  rows: InboxListRow[];
  tab: InboxTab;
  list: string;
  /** The sort order and what else the reader chose for the list. */
  viewKey: string;
  layout: InboxLayout;
  showNotes: boolean;
  selectedIndex: number;
  checkedIds: ReadonlySet<number>;
  minuteTick: number;
}) {
  const { firstRow, lastRow, topPadding, bottomPadding, totalHeight } = useVirtualRowWindow(scroller, {
    rowCount: rows.length,
    rowHeight: INBOX_ROW_HEIGHT,
    overscan: OVERSCAN,
  });
  useHoldRows(scroller, { list, rows, keyOf: rowKey, rowHeight: INBOX_ROW_HEIGHT, viewKey });
  return (
    <div style={{ minHeight: totalHeight }}>
      {topPadding > 0 ? <div style={{ height: topPadding }} /> : null}
      {rows.slice(firstRow, lastRow).map((row) => row.kind === "heading" ? (
        <SectionHeading key={rowKey(row)} section={row.section} count={row.count} />
      ) : (
        <InboxRow
          key={rowKey(row)}
          rowIndex={row.index}
          item={row.entry}
          tab={tab}
          layout={layout}
          showNotes={showNotes}
          domId={`inbox-row-${rowIdOf(row.entry)}`}
          selected={row.index === selectedIndex}
          checked={checkedIds.has(rowIdOf(row.entry))}
          minuteTick={minuteTick}
          {...handlers}
        />
      ))}
      {bottomPadding > 0 ? <div style={{ height: bottomPadding }} /> : null}
    </div>
  );
}
