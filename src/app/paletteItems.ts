import type { PullRequestSummary, WorkItemSummary } from "@/lib/azdoCommands";
import type { RecentPaletteEntry } from "@/lib/recentItems";

/** Work items and pull requests shown together, whichever source they came from. */
export const PALETTE_ITEM_LIMIT = 10;
export const PALETTE_RECENT_LIMIT = 8;

/** One work item or pull request in the palette. */
export type PaletteItem = {
  key: string;
  kind: "workItems" | "pullRequests";
  id: number;
  organizationId: string;
  title: string;
  /** Project of a work item, repository of a pull request. */
  place: string;
  person: string;
  state: string;
  workItemType: string;
  webUrl: string | null;
  /** Newest first within the same closeness. */
  date: string;
  mine: boolean;
  /** Text a search word may match. */
  haystack: string;
  workItem?: WorkItemSummary;
  pullRequest?: PullRequestSummary;
};

/** The signed-in user, by the names Azure DevOps puts on items. */
export type PaletteUser = { displayName?: string | null; uniqueName?: string | null } | null | undefined;

const same = (left: string | null | undefined, right: string | null | undefined) =>
  !!left && !!right && left.toLowerCase() === right.toLowerCase();

export const workItemKey = (organizationId: string, id: number) => `wi:${organizationId}:${id}`;
export const pullRequestKey = (organizationId: string, id: number) => `pr:${organizationId}:${id}`;

export function searchTerms(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function haystackOf(...parts: (string | null | undefined)[]): string {
  return parts.filter(Boolean).join("\n").toLowerCase();
}

export function fromWorkItem(item: WorkItemSummary, user?: PaletteUser): PaletteItem {
  return {
    key: workItemKey(item.organizationId, item.id),
    kind: "workItems",
    id: item.id,
    organizationId: item.organizationId,
    title: item.title,
    place: item.projectName ?? "",
    person: item.assignedTo ?? "",
    state: item.state ?? "",
    workItemType: item.workItemType ?? "",
    webUrl: item.webUrl ?? null,
    date: item.changedDate ?? "",
    mine: same(item.assignedToUniqueName, user?.uniqueName) || same(item.assignedTo, user?.displayName),
    haystack: haystackOf(item.title, item.projectName, item.workItemType, item.state, item.assignedTo, item.tags),
    workItem: item,
  };
}

function pullRequestState(pr: PullRequestSummary): string {
  const status = pr.status ?? "active";
  if (status === "active" && pr.isDraft) return "Draft";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export function fromPullRequest(pr: PullRequestSummary, user?: PaletteUser): PaletteItem {
  return {
    key: pullRequestKey(pr.organizationId, pr.pullRequestId),
    kind: "pullRequests",
    id: pr.pullRequestId,
    organizationId: pr.organizationId,
    title: pr.title,
    place: pr.repositoryName ?? "",
    person: pr.createdBy ?? "",
    state: pullRequestState(pr),
    workItemType: "",
    webUrl: pr.webUrl ?? null,
    date: pr.creationDate ?? "",
    mine: same(pr.createdBy, user?.displayName),
    haystack: haystackOf(pr.title, pr.repositoryName, pr.projectName, pr.createdBy, pr.sourceRefName, pr.targetRefName),
    pullRequest: pr,
  };
}

/** An item opened before. Its state is left out: it may have changed since. */
export function fromRecent(entry: RecentPaletteEntry): PaletteItem {
  const id = Number(entry.query);
  const workItem = entry.kind === "workItems";
  return {
    key: (workItem ? workItemKey : pullRequestKey)(entry.organizationId, id),
    kind: entry.kind,
    id,
    organizationId: entry.organizationId,
    title: entry.title,
    place: entry.detail ?? "",
    person: "",
    state: "",
    workItemType: "",
    webUrl: entry.webUrl,
    date: entry.viewedAt,
    mine: false,
    haystack: haystackOf(entry.title, entry.detail),
  };
}

/** A number is an exact ID; otherwise every word must appear somewhere in the item. */
export function matchesQuery(item: PaletteItem, query: string): boolean {
  if (/^\d+$/.test(query)) return String(item.id) === query;
  return searchTerms(query).every((term) => item.haystack.includes(term));
}

/** Closest first: the exact ID, then items opened lately, then the user's own, then the newest. */
export function rankItems(items: PaletteItem[], query: string, recentKeys: string[]): PaletteItem[] {
  const recency = new Map(recentKeys.map((key, index) => [key, index]));
  const exact = (item: PaletteItem) => Number(String(item.id) === query);
  return [...items].sort(
    (left, right) =>
      exact(right) - exact(left) ||
      (recency.get(left.key) ?? recentKeys.length) - (recency.get(right.key) ?? recentKeys.length) ||
      Number(right.mine) - Number(left.mine) ||
      right.date.localeCompare(left.date),
  );
}

/**
 * Joins batches in the order they arrive. A later batch never goes above an
 * earlier one, since Enter would then open another item than the reader saw;
 * it only fills in what the earlier copy of the same item did not know.
 */
export function joinBatches(batches: PaletteItem[][], limit = PALETTE_ITEM_LIMIT): PaletteItem[] {
  const joined = new Map<string, PaletteItem>();
  for (const batch of batches) {
    for (const item of batch) {
      const known = joined.get(item.key);
      if (!known) joined.set(item.key, item);
      else if (!known.workItem && !known.pullRequest) joined.set(item.key, item);
    }
  }
  return [...joined.values()].slice(0, limit);
}
