import { Filter } from "lucide-react";
import { activeColumnFilterCount } from "@/lib/columnFilters";
import { INBOX_FILTER_LABELS, type InboxFilterColumn } from "./inboxColumnFilters";

const COLUMNS: InboxFilterColumn[] = ["author", "kind", "repo"];

/** Author, Kind and Repo / Project value filters, in the list's tab band. */
export function InboxColumnFilterBar({
  columnFilters,
  onOpenFilter,
  onClear,
}: {
  columnFilters: Partial<Record<InboxFilterColumn, Set<string>>>;
  onOpenFilter: (column: InboxFilterColumn, anchorEl: HTMLButtonElement) => void;
  onClear: () => void;
}) {
  return (
    <div role="toolbar" aria-label="Inbox column filters" className="flex min-w-0 items-center gap-1 text-2xs text-muted-foreground">
      {activeColumnFilterCount(columnFilters) > 0 ? (
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear column filters"
          className="shrink-0 rounded px-1 text-link hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-ring"
        >
          Clear
        </button>
      ) : null}
      {COLUMNS.map((column) => (
        <button
          key={column}
          type="button"
          aria-label={`Filter by ${INBOX_FILTER_LABELS[column]}`}
          title={`Filter by ${INBOX_FILTER_LABELS[column]}`}
          onClick={(event) => onOpenFilter(column, event.currentTarget)}
          className={`inline-flex min-w-0 items-center gap-1 rounded px-1 hover:bg-secondary hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring ${
            columnFilters[column] !== undefined ? "bg-primary/10 font-medium text-link" : ""
          }`}
        >
          <span className="truncate">{INBOX_FILTER_LABELS[column]}</span>
          <Filter className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
