import {
  CircleCheck,
  GitMerge,
  GitPullRequest,
  GitPullRequestDraft,
  MessageSquare,
} from "lucide-react";
import type { LinkedPullRequestStatus, WorkItemSummary } from "@/lib/azdoCommands";
import { rowOpenComments, rowPrBadge } from "./linkedPullRequestStatus";
import { PR_MARKS, useShownPrMarks } from "./prMarkSettings";
import { useLinkedPullRequestStatuses } from "./useLinkedPullRequestStatuses";

/** The newest pull requests say where the work stands; older ones are not looked up. */
const MAX_LOOKUPS = 3;

const ICONS = {
  open: GitPullRequest,
  draft: GitPullRequestDraft,
  approved: CircleCheck,
  merged: GitMerge,
};

/** Pull request state in front of a grid row's title. */
export function LinkedPullRequestBadge({ item }: { item: WorkItemSummary }) {
  if (!item.pullRequestIds?.length) return <SyncedBadge item={item} />;
  return <LiveBadge item={item} pullRequestIds={item.pullRequestIds} />;
}

function LiveBadge({ item, pullRequestIds }: { item: WorkItemSummary; pullRequestIds: number[] }) {
  const newest = [...pullRequestIds].sort((a, b) => b - a).slice(0, MAX_LOOKUPS);
  const shown = useShownPrMarks();
  // Nothing to show needs no lookup, and a hidden comment count no thread request.
  const results = useLinkedPullRequestStatuses(
    item.organizationId,
    PR_MARKS.some(shown) ? newest : [],
    "row",
    shown("Open comments"),
  );
  // Wait for all of them, so the marker does not flip while they arrive.
  if (results.some((result) => result.isPending)) return <SyncedBadge item={item} />;
  // One that could not be read may be the blocked one; do not call the item merged.
  if (results.some((result) => result.data === undefined)) return <SyncedBadge item={item} />;
  const statuses = results
    .map((result) => result.data)
    .filter((status): status is LinkedPullRequestStatus => !!status);
  if (statuses.length === 0) return <SyncedBadge item={item} />;
  const badge = rowPrBadge(statuses);
  if (!badge) return null;
  const Icon = ICONS[badge.icon];
  const comments = shown("Open comments") ? rowOpenComments(statuses) : 0;
  const commentsLabel = `${comments} open comment${comments === 1 ? "" : "s"}`;
  return (
    <>
      {shown(badge.label) ? (
        <span
          className={`inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold ${badge.className}`}
          title={`${badge.label} · !${badge.pr.pullRequestId} ${badge.pr.title}`}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sr-only">Pull request: </span>
          <span className="sr-only">{badge.label}</span>
          {badge.short ? <span aria-hidden="true">{badge.short}</span> : null}
        </span>
      ) : null}
      {comments > 0 ? (
        <span
          className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-warning"
          title={commentsLabel}
        >
          <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
          <span aria-hidden="true">{comments}</span>
          <span className="sr-only">{commentsLabel}</span>
        </span>
      ) : null}
    </>
  );
}

/** What the local cache of active pull requests knows, without a request. */
function SyncedBadge({ item }: { item: WorkItemSummary }) {
  const shown = useShownPrMarks();
  return (
    <>
      {item.hasActivePullRequest && shown("In review") ? <PrIcon className="text-primary" label="Has linked PR (Active)" /> : null}
      {item.hasDraftPullRequest && shown("Draft") ? <PrIcon className="text-warning" label="Has linked PR (Draft)" /> : null}
    </>
  );
}

function PrIcon({ className, label }: { className: string; label: string }) {
  return (
    <GitPullRequest role="img" className={`h-3.5 w-3.5 shrink-0 ${className}`} aria-label={label}>
      <title>{label}</title>
    </GitPullRequest>
  );
}
