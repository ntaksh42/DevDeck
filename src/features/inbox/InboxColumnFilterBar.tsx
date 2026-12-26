import { Filter } from "lucide-react";
import { activeColumnFilterCount } from "@/lib/columnFilters";
import { INBOX_COLUMNS, INBOX_EXTRA_CELL, INBOX_SUBJECT_CELL } from "./InboxRow";
import { INBOX_FILTER_LABELS, type InboxFilterColumn } from "./inboxColumnFilters";

/** Column headers over the rows; Author, Kind and Repo / Project each open a value filter. */
export function InboxColumnFilterBar({
  columnFilters,
  onOpenFilter,
  onClear,
}: {
  columnFilters: Partial<Record<InboxFilterColumn, Set<string>>>;
  onOpenFilter: (column: InboxFilterColumn, anchorEl: HTMLButtonElement) => void;
  onClear: () => void;
}) {
  function filterButton(column: InboxFilterColumn) {
    const active = columnFilters[column] !== undefined;
    return (
      <button
        type="button"
        aria-label={`Filter by ${INBOX_FILTER_LABELS[column]}`}
        title={`Filter by ${INBOX_FILTER_LABELS[column]}`}
        onClick={(event) => onOpenFilter(column, event.currentTarget)}
        className={`-ml-1 inline-flex min-w-0 items-center gap-1 rounded px-1 font-medium hover:bg-secondary hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring ${
          active ? "bg-primary/10 text-link" : ""
        }`}
      >
        <span className="truncate">{INBOX_FILTER_LABELS[column]}</span>
        <Filter className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
      </button>
    );
  }
  return (
    <div
      role="toolbar"
      aria-label="Inbox column filters"
      // The rows' scroller keeps room for its scroll bar; so does the header, to stay aligned.
      className="shrink-0 overflow-hidden border-b border-border bg-muted/40 text-2xs text-muted-foreground [scrollbar-gutter:stable]"
    >
      <div className="[container-type:inline-size]">
        <div className={`${INBOX_COLUMNS} h-6`}>
          <span />
          <span className="flex min-w-0">{filterButton("author")}</span>
          <span className="flex min-w-0 items-center gap-2">
            <span className="font-medium">Comment</span>
            <span className="flex min-w-0 pl-1">{filterButton("kind")}</span>
            {activeColumnFilterCount(columnFilters) > 0 ? (
              <button
                type="button"
                onClick={onClear}
                className="shrink-0 rounded px-1 text-link hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-ring"
              >
                Clear column filters
              </button>
            ) : null}
          </span>
          <span className={`${INBOX_SUBJECT_CELL} min-w-0`}>{filterButton("repo")}</span>
          <span className={`${INBOX_EXTRA_CELL} font-medium`}>Claude</span>
          <span className={INBOX_EXTRA_CELL} />
          <span className="text-right font-medium">When</span>
        </div>
      </div>
    </div>
  );
}
