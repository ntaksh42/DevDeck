import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";

export const OPEN_PR_DIFF_REVIEW_EVENT = "devdeck:open-pr-diff-review";

export const OPEN_LINKED_DIFF = "devdeck:open-linked-diff";
export type LinkedDiff = { organizationId: string; repositoryId?: string | null; pullRequestId: number };

export function openLinkedDiff(target: LinkedDiff) {
  window.dispatchEvent(new CustomEvent(OPEN_LINKED_DIFF, { detail: target }));
}

export type OpenPrDiffReviewDetail = {
  pr: ReviewPullRequestSummary;
  /** Opens on this file instead of the first one. */
  filePath?: string;
  /** Gets focus back when the review closes (the grid row, typically). */
  returnFocus: HTMLElement | null;
};

/**
 * Opens the full-window file review for a pull request. The review is mounted
 * once at the app root (PrDiffReviewHost), so any view can open it.
 */
export function openPrDiffReview(pr: ReviewPullRequestSummary, filePath?: string): void {
  const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const detail: OpenPrDiffReviewDetail = { pr, filePath, returnFocus };
  window.dispatchEvent(new CustomEvent<OpenPrDiffReviewDetail>(OPEN_PR_DIFF_REVIEW_EVENT, { detail }));
}

/** Azure DevOps' own view of one file in the PR. */
export function fileWebUrl(prWebUrl: string | null, path: string): string | null {
  if (!prWebUrl) return null;
  return `${prWebUrl}?_a=files&path=${encodeURIComponent(path)}`;
}

/**
 * Azure DevOps' link to lines of a file. Without columns the lines are taken
 * whole: up to the first column of the line after the last one.
 */
export function linesWebUrl(
  fileUrl: string,
  start: number,
  end: number,
  columns?: { startOffset: number; endOffset: number },
): string {
  const lineEnd = columns ? end : end + 1;
  return `${fileUrl}&line=${start}&lineEnd=${lineEnd}&lineStartColumn=${columns?.startOffset ?? 1}&lineEndColumn=${columns?.endOffset ?? 1}&lineStyle=plain`;
}
