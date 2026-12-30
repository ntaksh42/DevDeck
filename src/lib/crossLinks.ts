// Cross-navigation between linked pull requests and work items. The preview
// panels are deep in the tree, so they ask for another item via window custom
// events: the App shell opens pull requests, WorkItemDialogHost opens work items.

import type { WorkItemSummary } from "@/lib/azdoCommands";

export const NAVIGATE_WORK_ITEM_EVENT = "azdodeck:navigate:work-item";
export const NAVIGATE_PULL_REQUEST_EVENT = "azdodeck:navigate:pull-request";

export const NAVIGATE_PIPELINE_RUN_EVENT = "azdodeck:navigate:pipeline-run";

export const NAVIGATE_SEARCH_EVENT = "azdodeck:navigate:search";

/** A search to run in the Search view, closed pull requests included. */
export type NavigateSearchDetail = {
  query: string;
  scope: "all" | "pullRequests" | "workItems";
};

export type NavigateWorkItemDetail = {
  /** Spares the lookup by id when the caller already has the item. */
  item?: WorkItemSummary;
  organizationId?: string;
  workItemId: number;
};

export type NavigatePullRequestDetail = {
  organizationId?: string;
  repositoryId?: string | null;
  pullRequestId: number;
  /** The comment to show in the diff, by its line should the thread not be on it any more. */
  thread?: { id: number; filePath: string; line: number | null };
};

export type NavigatePipelineRunDetail = {
  organizationId: string;
  projectId: string;
  definitionId: number;
  buildId: number;
};

// Matches Azure DevOps work item mentions like "AB#1234".
const WORK_ITEM_MENTION_PATTERN = /\bAB#(\d+)/gi;

/** Extracts unique work item ids referenced as `AB#NNN` across the given texts. */
export function extractWorkItemMentions(texts: (string | null | undefined)[]): number[] {
  const ids = new Set<number>();
  for (const text of texts) {
    if (!text) continue;
    for (const match of text.matchAll(WORK_ITEM_MENTION_PATTERN)) {
      const id = Number(match[1]);
      if (Number.isFinite(id) && id > 0) ids.add(id);
    }
  }
  return [...ids].sort((a, b) => a - b);
}

export function navigateToWorkItem(detail: NavigateWorkItemDetail): void {
  window.dispatchEvent(new CustomEvent(NAVIGATE_WORK_ITEM_EVENT, { detail }));
}

export function navigateToPullRequest(detail: NavigatePullRequestDetail): void {
  window.dispatchEvent(new CustomEvent(NAVIGATE_PULL_REQUEST_EVENT, { detail }));
}

export function navigateToPipelineRun(detail: NavigatePipelineRunDetail): void {
  window.dispatchEvent(new CustomEvent(NAVIGATE_PIPELINE_RUN_EVENT, { detail }));
}

export function navigateToSearch(detail: NavigateSearchDetail): void {
  window.dispatchEvent(new CustomEvent(NAVIGATE_SEARCH_EVENT, { detail }));
}
