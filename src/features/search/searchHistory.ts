import { readStoredJson, writeStoredJson } from "@/lib/storage";
import type { PrStatusFilter, SearchScope } from "./searchTypes";

export const SEARCH_HISTORY_STORAGE_KEY = "azdodeck:search:history:v1";
const MAX_HISTORY_ENTRIES = 20;

export type SearchHistoryEntry = {
  id: string;
  query: string;
  scope: SearchScope;
  organizationId: string;
  projectName: string;
  prStatuses: PrStatusFilter[];
  wiState: string;
  createdBy: string;
  fromDate: string;
  toDate: string;
  usedAt: string;
};

function isHistoryEntry(value: unknown): value is SearchHistoryEntry {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    typeof item.query === "string" &&
    typeof item.scope === "string" &&
    typeof item.organizationId === "string" &&
    typeof item.projectName === "string" &&
    Array.isArray(item.prStatuses) &&
    typeof item.wiState === "string" &&
    typeof item.createdBy === "string" &&
    typeof item.fromDate === "string" &&
    typeof item.toDate === "string" &&
    typeof item.usedAt === "string"
  );
}

export function loadSearchHistory(): SearchHistoryEntry[] {
  return readStoredJson(
    SEARCH_HISTORY_STORAGE_KEY,
    (raw) => (Array.isArray(raw) ? raw.filter(isHistoryEntry).slice(0, MAX_HISTORY_ENTRIES) : undefined),
    [],
  );
}

export function saveSearchHistory(entries: SearchHistoryEntry[]): void {
  writeStoredJson(SEARCH_HISTORY_STORAGE_KEY, entries.slice(0, MAX_HISTORY_ENTRIES));
}

export function recordSearchHistory(
  current: SearchHistoryEntry[],
  entry: Omit<SearchHistoryEntry, "id" | "usedAt">,
): SearchHistoryEntry[] {
  const key = [
    entry.organizationId,
    entry.scope,
    entry.query.trim().toLowerCase(),
    entry.projectName.trim().toLowerCase(),
    [...entry.prStatuses].sort().join(","),
    entry.wiState.trim().toLowerCase(),
    entry.createdBy.trim().toLowerCase(),
    entry.fromDate,
    entry.toDate,
  ].join("|");
  const next: SearchHistoryEntry = {
    ...entry,
    id: key,
    usedAt: new Date().toISOString(),
  };
  const deduped = [next, ...current.filter((item) => item.id !== key)].slice(0, MAX_HISTORY_ENTRIES);
  saveSearchHistory(deduped);
  return deduped;
}
