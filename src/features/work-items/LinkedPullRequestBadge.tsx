import { GitPullRequest } from "lucide-react";
import type { LinkedPullRequestStatus, WorkItemSummary } from "@/lib/azdoCommands";
import { rowPrBadge } from "./linkedPullRequestStatus";
import { useLinkedPullRequestStatuses } from "./useLinkedPullRequestStatuses";

/** The newest pull requests say where the work stands; older ones are not looked up. */
const MAX_LOOKUPS = 3;

/** Pull request state in front of a grid row's title. */
export function LinkedPullRequestBadge({ item }: { item: WorkItemSummary }) {
  if (!item.pullRequestIds?.length) return <SyncedBadge item={item} />;
  return <LiveBadge item={item} pullRequestIds={item.pullRequestIds} />;
}

function LiveBadge({ item, pullRequestIds }: { item: WorkItemSummary; pullRequestIds: number[] }) {
  const newest = [...pullRequestIds].sort((a, b) => b - a).slice(0, MAX_LOOKUPS);
  const results = useLinkedPullRequestStatuses(item.organizationId, newest, "row");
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
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold ${badge.className}`}
      title={`!${badge.pr.pullRequestId} ${badge.pr.title}`}
    >
      <GitPullRequest className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="sr-only">Pull request: </span>
      {badge.label}
    </span>
  );
}

/** What the local cache of active pull requests knows, without a request. */
function SyncedBadge({ item }: { item: WorkItemSummary }) {
  return (
    <>
      {item.hasActivePullRequest ? <PrIcon className="text-primary" label="関連PRあり (Active)" /> : null}
      {item.hasDraftPullRequest ? <PrIcon className="text-warning" label="関連PRあり (Draft)" /> : null}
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
