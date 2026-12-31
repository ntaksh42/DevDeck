import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";
import type { NavigatePullRequestDetail } from "@/lib/crossLinks";

export const OPEN_PR_DIFF_REVIEW_EVENT = "devdeck:open-pr-diff-review";

export const OPEN_LINKED_DIFF = "devdeck:open-linked-diff";
export type LinkedDiff = { organizationId: string; repositoryId?: string | null; pullRequestId: number; thread?: NavigatePullRequestDetail["thread"]; resumeReview?: boolean; github?: boolean };

export function openLinkedDiff(target: LinkedDiff) {
  window.dispatchEvent(new CustomEvent(OPEN_LINKED_DIFF, { detail: target }));
}

export type OpenPrDiffReviewDetail = {
  pr: ReviewPullRequestSummary;
  /** Opens on this file instead of the first one. */
  filePath?: string;
  /** Ordered list the PR was opened from, used by Submit & next and Alt+J / Alt+K. */
  queue?: ReviewPullRequestSummary[];
  /** Keeps the originating grid aligned with the PR shown when the diff closes. */
  onSelectPr?: (pr: ReviewPullRequestSummary) => void;
  /** Gets focus back when the review closes (the grid row, typically). */
  returnFocus: HTMLElement | null;
};

export const samePr = (a: ReviewPullRequestSummary, b: ReviewPullRequestSummary) =>
  a.organizationId === b.organizationId &&
  a.repositoryId === b.repositoryId &&
  a.pullRequestId === b.pullRequestId;

/** Next unvoted PR after `current` in `queue`, wrapping around; null when none remains. */
export function nextUnvotedPr(
  current: ReviewPullRequestSummary,
  queue?: ReviewPullRequestSummary[],
): ReviewPullRequestSummary | null {
  if (!queue || queue.length < 2) return null;
  const start = queue.findIndex((candidate) => samePr(candidate, current));
  if (start < 0) return null;
  for (let offset = 1; offset < queue.length; offset += 1) {
    const candidate = queue[(start + offset) % queue.length];
    if (!candidate.myVote) return candidate;
  }
  return null;
}

/** The PR before or after `current` in `queue`, voted on or not; null at the ends. */
export function neighbourPr(
  current: ReviewPullRequestSummary,
  queue: ReviewPullRequestSummary[],
  direction: 1 | -1,
): ReviewPullRequestSummary | null {
  const at = queue.findIndex((candidate) => samePr(candidate, current));
  return at < 0 ? null : (queue[at + direction] ?? null);
}

/**
 * Opens the full-window file review for a pull request. The review is mounted
 * once at the app root (PrDiffReviewHost), so any view can open it.
 */
export function openPrDiffReview(
  pr: ReviewPullRequestSummary,
  filePath?: string,
  options?: Pick<OpenPrDiffReviewDetail, "queue" | "onSelectPr">,
): void {
  const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const detail: OpenPrDiffReviewDetail = { pr, filePath, returnFocus, ...options };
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
