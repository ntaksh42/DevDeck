import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { getActionInboxCounts, listActionInboxItems } from "@/lib/azdoCommands";
import { applyColumnFilters, columnFilterUniqueValues } from "@/lib/columnFilters";
import { INBOX_FILTERABLE_COLUMNS, type InboxFilterColumn } from "./inboxColumnFilters";
import { sortInboxEntries, type InboxSort } from "./inboxSort";
import { entryItems, foldInboxItems, matchesInboxGroup } from "./inboxGroups";
import { matchesInboxFilter, type InboxEntry, type InboxGroup, type InboxTab } from "./inboxPresentation";

/** Sidebar badge: the number of open Inbox items, the same count the Inbox lists. */
export function useInboxBadge(): number | null {
  const counts = useQuery({
    queryKey: ["actionInbox", "counts"],
    queryFn: () => getActionInboxCounts(),
    staleTime: 30_000,
  });
  return counts.data?.open ?? null;
}

/** The rows of the Inbox for one tab, filtered by text, columns and group. */
export function useInboxEntries({
  tab,
  organizationId,
  filterText,
  columnFilters,
  group,
  sort,
}: {
  tab: InboxTab;
  organizationId: string;
  filterText: string;
  columnFilters: Partial<Record<InboxFilterColumn, Set<string>>>;
  group: InboxGroup;
  sort: InboxSort;
}) {
  const listQuery = useQuery({
    queryKey: ["actionInbox", "list", tab, organizationId],
    queryFn: () =>
      listActionInboxItems({ state: tab, organizationId: organizationId || undefined }),
    staleTime: 15_000,
  });

  const searchMatches = useMemo<InboxEntry[]>(
    () => {
      const items = listQuery.data ?? [];
      // Finished and snoozed items are brought back one by one.
      const rows = tab === "open" ? foldInboxItems(items) : items;
      return filterText.trim()
        ? rows.filter((entry) => entryItems(entry).some((item) => matchesInboxFilter(item, filterText)))
        : rows;
    },
    [listQuery.data, tab, filterText],
  );
  /** Values each column filter offers: those present once the text filter has applied. */
  const columnUniqueValues = useMemo(
    () => columnFilterUniqueValues(searchMatches, INBOX_FILTERABLE_COLUMNS),
    [searchMatches],
  );
  const textMatches = useMemo(
    () => applyColumnFilters(searchMatches, columnFilters, INBOX_FILTERABLE_COLUMNS),
    [searchMatches, columnFilters],
  );
  const entries = useMemo(
    () => sortInboxEntries(group === "all" ? textMatches : textMatches.filter((entry) => matchesInboxGroup(entry, group)), sort),
    [textMatches, group, sort],
  );
  /** Rows per group for the current text and column filters. */
  const groupCounts = useMemo<Record<InboxGroup, number>>(() => {
    const count = (value: InboxGroup) => textMatches.filter((entry) => matchesInboxGroup(entry, value)).length;
    return {
      all: textMatches.length,
      mention: count("mention"),
      assign: count("assign"),
      review: count("review"),
    };
  }, [textMatches]);

  return {
    entries,
    groupCounts,
    columnUniqueValues,
    isLoading: listQuery.isLoading,
    error: listQuery.isError ? listQuery.error : null,
    refetch: () => void listQuery.refetch(),
  };
}
