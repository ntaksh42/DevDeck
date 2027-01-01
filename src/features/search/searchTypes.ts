import type {
  CodeSearchHit,
  PullRequestSummary,
  WikiSearchHit,
  WorkItemSummary,
} from "@/lib/azdoCommands";

export type SearchScope = "all" | "pullRequests" | "workItems" | "wiki" | "code";
export type PrStatusFilter = "active" | "completed" | "abandoned";

export const SEARCH_SCOPES: readonly { id: SearchScope; label: string }[] = [
  { id: "all", label: "All" },
  { id: "pullRequests", label: "Pull Requests" },
  { id: "workItems", label: "Work Items" },
  { id: "wiki", label: "Wiki" },
  { id: "code", label: "Code" },
];

export const PR_STATUS_OPTIONS: readonly { id: PrStatusFilter; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "completed", label: "Completed" },
  { id: "abandoned", label: "Abandoned" },
];

export type SearchFilters = {
  projectName: string;
  prStatuses: PrStatusFilter[];
  wiState: string;
  createdBy: string;
  fromDate: string;
  toDate: string;
};

export const DEFAULT_SEARCH_FILTERS: SearchFilters = {
  projectName: "",
  prStatuses: ["active"],
  wiState: "",
  createdBy: "",
  fromDate: "",
  toDate: "",
};

export type SearchResultItem =
  | {
      kind: "pullRequests";
      key: string;
      title: string;
      subtitle: string;
      badge: string;
      date: string | null;
      webUrl: string | null;
      cached?: boolean;
      data: PullRequestSummary;
    }
  | {
      kind: "workItems";
      key: string;
      title: string;
      subtitle: string;
      badge: string;
      date: string | null;
      webUrl: string | null;
      cached?: boolean;
      data: WorkItemSummary;
    }
  | {
      kind: "wiki";
      key: string;
      title: string;
      subtitle: string;
      badge: string;
      date: string | null;
      webUrl: string;
      data: WikiSearchHit;
    }
  | {
      kind: "code";
      key: string;
      title: string;
      subtitle: string;
      badge: string;
      date: string | null;
      webUrl: string;
      data: CodeSearchHit;
    };

export function hasAuthorOrDateFilter(filters: SearchFilters): boolean {
  return Boolean(filters.createdBy.trim() || filters.fromDate || filters.toDate);
}

export function hasActiveFilters(filters: SearchFilters): boolean {
  const nonDefaultPr =
    filters.prStatuses.length !== 1 || filters.prStatuses[0] !== "active";
  return Boolean(
    filters.projectName.trim() ||
      filters.wiState.trim() ||
      filters.createdBy.trim() ||
      filters.fromDate ||
      filters.toDate ||
      nonDefaultPr,
  );
}

export function activeFilterCount(filters: SearchFilters): number {
  let count = 0;
  if (filters.projectName.trim()) count += 1;
  if (filters.prStatuses.length !== 1 || filters.prStatuses[0] !== "active") count += 1;
  if (filters.wiState.trim()) count += 1;
  if (filters.createdBy.trim()) count += 1;
  if (filters.fromDate || filters.toDate) count += 1;
  return count;
}

export function canRunSearch(query: string, filters: SearchFilters): boolean {
  const trimmed = query.trim().replace(/^#(?=\d+$)/, "");
  if (/^\d+$/.test(trimmed)) return trimmed.length >= 1;
  if (trimmed.length >= 2) return true;
  if (trimmed.length === 0 && hasActiveFilters(filters)) return true;
  return false;
}
