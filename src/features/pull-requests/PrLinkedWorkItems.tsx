import { useQuery } from "@tanstack/react-query";
import { getWorkItemSummaries, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { navigateToWorkItem } from "@/lib/crossLinks";
import { WorkItemStatePill, WorkItemTypeBadge } from "@/features/work-items/WorkItemBadges";
import { PrPreviewSection } from "./PrPreviewSection";
import { useLinkedWorkItemIds } from "./useLinkedWorkItemIds";

/** Linked work items with their type, title and state; the number alone until those load. */
export function PrLinkedWorkItems({ pr }: { pr: ReviewPullRequestSummary }) {
  const { ids } = useLinkedWorkItemIds(pr);
  const summariesQuery = useQuery({
    queryKey: ["prWorkItemSummaries", pr.organizationId, ids.join(",")],
    queryFn: () => getWorkItemSummaries({ organizationId: pr.organizationId, ids }),
    enabled: ids.length > 0,
    staleTime: 60_000,
    retry: false,
  });
  if (ids.length === 0) return null;
  const byId = new Map(summariesQuery.data?.map((item) => [item.id, item]));

  return (
    <PrPreviewSection title={`Linked work items (${ids.length})`} collapseId="workItems" className="px-2">
      <div className="space-y-1 pb-2">
        {ids.map((id) => {
          const item = byId.get(id);
          return (
            <button
              key={id}
              type="button"
              onClick={() => navigateToWorkItem({ organizationId: pr.organizationId, workItemId: id })}
              className="flex w-full min-w-0 items-center gap-1.5 rounded border border-border bg-card px-1.5 py-1 text-left text-xs hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-ring"
              title={item ? `${item.title} — open in Work Items` : `Open work item ${id} in Work Items`}
            >
              {item?.workItemType ? <WorkItemTypeBadge type={item.workItemType} /> : null}
              <span className="shrink-0 font-mono text-2xs text-primary">#{id}</span>
              <span className="min-w-0 flex-1 truncate">{item?.title}</span>
              {item?.state ? <WorkItemStatePill state={item.state} /> : null}
            </button>
          );
        })}
      </div>
    </PrPreviewSection>
  );
}
