import { useState } from "react";
import { readStoredJson, storageKey, writeStoredJson } from "@/lib/storage";
import type { SortDirection } from "@/lib/utils";
import { inboxTypeLabel, type InboxEntry } from "./inboxPresentation";

export type InboxSortKey = "type" | "author" | "when";
export type InboxSort = { key: InboxSortKey; direction: SortDirection };

/** The order the service lists items in: newest first. */
export const DEFAULT_INBOX_SORT: InboxSort = { key: "when", direction: "desc" };

const STORAGE_KEY = storageKey("azdodeck:inbox:sort", 1);

function parseSort(raw: unknown): InboxSort | undefined {
  const { key, direction } = (raw ?? {}) as Partial<InboxSort>;
  return (key === "type" || key === "author" || key === "when") && (direction === "asc" || direction === "desc")
    ? { key, direction }
    : undefined;
}

/** `entries` come newest first; rows with the same type or author keep that order in both directions. */
export function sortInboxEntries(entries: InboxEntry[], { key, direction }: InboxSort): InboxEntry[] {
  if (key === "when") return direction === "desc" ? entries : [...entries].reverse();
  const value = key === "type" ? inboxTypeLabel : (entry: InboxEntry) => entry.author ?? "";
  const sign = direction === "asc" ? 1 : -1;
  return [...entries].sort((a, b) => sign * value(a).localeCompare(value(b)));
}

/** The list's order, kept between sessions. The same column again turns it around. */
export function useInboxSort() {
  const [sort, setSort] = useState(() => readStoredJson(STORAGE_KEY, parseSort, DEFAULT_INBOX_SORT));
  function sortBy(key: InboxSortKey) {
    const flipped = sort.direction === "asc" ? "desc" : "asc";
    const next: InboxSort = { key, direction: key === sort.key ? flipped : key === "when" ? "desc" : "asc" };
    setSort(next);
    writeStoredJson(STORAGE_KEY, next);
  }
  return { sort, sortBy };
}
