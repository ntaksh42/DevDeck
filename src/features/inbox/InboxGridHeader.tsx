import { useState, type KeyboardEvent } from "react";
import { ChevronDown, ChevronUp, Filter } from "lucide-react";
import { nextSegmentIndex } from "@/components/segmentedFilter";
import { inboxColumns, type InboxLayout } from "./inboxColumns";
import { INBOX_FILTER_LABELS, type InboxFilterColumn } from "./inboxColumnFilters";
import type { InboxSort, InboxSortKey } from "./inboxSort";

export type InboxGridHeaderProps = {
  sort: InboxSort;
  onSort: (key: InboxSortKey) => void;
  columnFilters: Partial<Record<InboxFilterColumn, Set<string>>>;
  onOpenFilter: (column: InboxFilterColumn, anchorEl: HTMLButtonElement) => void;
};

/** The list's column names: press one to sort, its funnel to filter by value. */
export function InboxGridHeader({ layout, showNotes, width, sort, onSort, columnFilters, onOpenFilter }: InboxGridHeaderProps & {
  layout: InboxLayout;
  /** Whether Claude's verdict has a column. */
  showNotes: boolean;
  /** Width of the rows, without the scrollbar beside them, so the columns line up. */
  width: number;
}) {
  // One Tab stop; the arrow keys move between the buttons, so Shift+Tab from the rows stays short.
  const [tabStop, setTabStop] = useState("Sort by Type");
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const buttons = [...event.currentTarget.querySelectorAll("button")];
    const next = nextSegmentIndex(event.key, buttons.indexOf(document.activeElement as HTMLButtonElement), buttons.length);
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    buttons[next].focus();
  }
  const stop = (name: string) => ({ "aria-label": name, tabIndex: name === tabStop ? 0 : -1, onFocus: () => setTabStop(name) });

  function column(label: string, { sortKey, filter, end }: { sortKey?: InboxSortKey; filter?: InboxFilterColumn; end?: boolean } = {}) {
    const sorted = sortKey === sort.key;
    const Arrow = sort.direction === "asc" ? ChevronUp : ChevronDown;
    return (
      <span className={`flex min-w-0 items-center gap-0.5 ${end ? "justify-end" : ""}`}>
        {sortKey ? (
          <button
            type="button"
            {...stop(`Sort by ${label}`)}
            aria-pressed={sorted}
            onClick={() => onSort(sortKey)}
            className={`flex min-w-0 items-center rounded hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring ${sorted ? "text-foreground" : ""}`}
          >
            <span className="truncate">{label}</span>
            {sorted ? <Arrow className="h-3 w-3 shrink-0" aria-hidden="true" /> : null}
          </button>
        ) : <span className="truncate">{label}</span>}
        {filter ? (
          <button
            type="button"
            {...stop(`Filter by ${INBOX_FILTER_LABELS[filter]}`)}
            title={`Filter by ${INBOX_FILTER_LABELS[filter]}`}
            onClick={(event) => onOpenFilter(filter, event.currentTarget)}
            className={`shrink-0 rounded p-0.5 focus:outline-none focus:ring-2 focus:ring-ring ${
              columnFilters[filter] !== undefined ? "bg-primary/10 text-primary" : "hover:text-foreground"
            }`}
          >
            <Filter className="h-2.5 w-2.5" aria-hidden="true" />
          </button>
        ) : null}
      </span>
    );
  }
  return (
    <div className="shrink-0 border-b border-border bg-muted">
      <div
        role="toolbar"
        aria-label="Inbox columns"
        onKeyDown={handleKeyDown}
        style={{ width: width || undefined }}
        className={`${inboxColumns(layout, showNotes)} h-8 text-2xs font-semibold text-muted-foreground`}
      >
        {column("Type", { sortKey: "type", filter: "type" })}
        {column("Author", { sortKey: "author", filter: "author" })}
        {column("Comment")}
        {column("Item", { filter: "repo" })}
        {showNotes && layout !== "narrow" ? column("Claude") : null}
        {column("When", { sortKey: "when", end: true })}
      </div>
    </div>
  );
}
