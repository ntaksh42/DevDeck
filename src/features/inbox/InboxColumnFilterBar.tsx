import { Filter } from "lucide-react";
import { activeColumnFilterCount } from "@/lib/columnFilters";
import {
  INBOX_FILTER_COLUMNS,
  INBOX_FILTER_LABELS,
  type InboxFilterColumn,
} from "./inboxColumnFilters";

/** Column headers of the Inbox list: each opens a value filter (Kind / Author / Repo). */
export function InboxColumnFilterBar({
  columnFilters,
  onOpenFilter,
  onClear,
}: {
  columnFilters: Partial<Record<InboxFilterColumn, Set<string>>>;
  onOpenFilter: (column: InboxFilterColumn, anchorEl: HTMLButtonElement) => void;
  onClear: () => void;
}) {
  const activeCount = activeColumnFilterCount(columnFilters);
  return (
    <div
      role="toolbar"
      aria-label="Inbox column filters"
      className="flex shrink-0 items-center gap-1.5 border-b border-border bg-muted/40 px-2 py-1 text-2xs text-muted-foreground"
    >
      <span className="shrink-0 font-medium text-muted-foreground">Filter:</span>
      {INBOX_FILTER_COLUMNS.map((column) => {
        const active = columnFilters[column] !== undefined;
        return (
          <button
            key={column}
            type="button"
            aria-label={`Filter by ${INBOX_FILTER_LABELS[column]}`}
            onClick={(event) => onOpenFilter(column, event.currentTarget)}
            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-medium hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-ring ${
              active
                ? "border-primary/40 bg-primary/10 text-primary"
                : "border-border bg-card text-muted-foreground"
            }`}
          >
            <span>{INBOX_FILTER_LABELS[column]}</span>
            <Filter className="h-2.5 w-2.5" aria-hidden="true" />
          </button>
        );
      })}
      {activeCount > 0 ? (
        <button
          type="button"
          onClick={onClear}
          className="ml-auto rounded px-1 py-0.5 normal-case hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-ring"
        >
          Clear column filters
        </button>
      ) : null}
    </div>
  );
}
