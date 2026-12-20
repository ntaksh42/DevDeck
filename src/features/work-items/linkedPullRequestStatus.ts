import type { LinkedPullRequestStatus } from "@/lib/azdoCommands";
import { formatRelativeDate } from "@/lib/utils";

const VIOLET = "text-violet-700 dark:text-violet-400";

export type PrBadge = { label: string; className: string };

/**
 * A grid row keeps the title wide: only states that wait for the owner are
 * spelled out (`short`), the others are told apart by icon and color.
 */
export type RowPrBadge = PrBadge & { icon: "open" | "draft" | "approved" | "merged"; short?: string };

/**
 * Markers in the order a bug's owner needs to act on them. A work item with
 * several pull requests shows the first that applies to any of them, so one
 * merged PR never hides another that is still blocked.
 */
const BADGES: (RowPrBadge & { applies: (pr: LinkedPullRequestStatus) => boolean })[] = [
  { label: "CI failed", icon: "open", short: "CI ✕", className: "text-destructive", applies: (pr) => isActive(pr) && pr.ciStatus === "failed" },
  { label: "Conflicts", icon: "open", short: "Conflict", className: "text-destructive", applies: (pr) => isActive(pr) && pr.hasConflicts },
  { label: "Changes requested", icon: "open", short: "Waiting", className: "text-destructive", applies: (pr) => isActive(pr) && pr.changesRequested },
  { label: "In review", icon: "open", className: "text-primary", applies: (pr) => isActive(pr) && !pr.isDraft && !pr.approved },
  { label: "Draft", icon: "draft", className: "text-warning", applies: (pr) => isActive(pr) && pr.isDraft },
  { label: "Approved", icon: "approved", className: "text-success", applies: isActive },
  { label: "Merged", icon: "merged", className: VIOLET, applies: (pr) => pr.status === "completed" },
];

function isActive(pr: LinkedPullRequestStatus): boolean {
  return pr.status === "active";
}

/** The marker for a grid row and the pull request it is about; null when all were abandoned. */
export function rowPrBadge(
  prs: LinkedPullRequestStatus[],
): (RowPrBadge & { pr: LinkedPullRequestStatus }) | null {
  for (const { applies, ...badge } of BADGES) {
    const pr = prs.find(applies);
    if (pr) return { ...badge, pr };
  }
  return null;
}

export function prStatusLabel(pr: LinkedPullRequestStatus): string {
  if (isActive(pr)) return pr.isDraft ? "Draft" : "Active";
  return pr.status.charAt(0).toUpperCase() + pr.status.slice(1);
}

/** What the pull request waits for, or when it closed; most urgent first. */
export function prDetailParts(pr: LinkedPullRequestStatus): { text: string; urgent?: boolean }[] {
  const target = { text: `→ ${pr.targetBranch}` };
  if (!isActive(pr)) {
    const verb = pr.status === "completed" ? "Merged" : "Abandoned";
    return [{ text: pr.closedDate ? `${verb} ${formatRelativeDate(pr.closedDate)}` : verb }, target];
  }
  const parts: { text: string; urgent?: boolean }[] = [];
  if (pr.ciStatus === "failed") parts.push({ text: "✕ CI failed", urgent: true });
  if (pr.hasConflicts) parts.push({ text: "✕ Conflicts", urgent: true });
  if (pr.ciStatus === "in_progress") parts.push({ text: "CI pending" });
  if (pr.ciStatus === "succeeded") parts.push({ text: "CI passed" });
  parts.push({
    text: pr.reviewerCount > 0 ? `${pr.approvals}/${pr.reviewerCount} approved` : "No reviewers",
  });
  if (pr.openCommentCount) {
    parts.push({ text: `${pr.openCommentCount} open comment${pr.openCommentCount === 1 ? "" : "s"}` });
  }
  parts.push(target);
  return parts;
}

/** Unresolved comment threads over the open pull requests; none if one could not be counted. */
export function rowOpenComments(prs: LinkedPullRequestStatus[]): number {
  const counts = prs.filter(isActive).map((pr) => pr.openCommentCount);
  if (counts.includes(null)) return 0;
  return counts.reduce<number>((sum, count) => sum + (count ?? 0), 0);
}

/** The signed-in user's vote. Not having voted only matters while the PR is open. */
export function ownVoteBadge(voteLabel: string | null, open: boolean): PrBadge | null {
  switch (voteLabel) {
    case null:
      return null;
    case "Approved":
    case "Approved w/ Suggestions":
      return { label: "✓ You approved", className: "text-success" };
    case "Rejected":
      return { label: "You: Rejected", className: "text-destructive" };
    case "No Vote":
      return { label: "You: No vote", className: open ? "text-warning" : "text-muted-foreground" };
    default:
      return { label: `You: ${voteLabel}`, className: "text-warning" };
  }
}
