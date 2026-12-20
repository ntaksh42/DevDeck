import { useQuery } from "@tanstack/react-query";
import { getWorkItemSummaries, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { navigateToWorkItem } from "@/lib/crossLinks";
import { WorkItemStatePill, WorkItemTypeBadge } from "@/features/work-items/WorkItemBadges";
import { PREVIEW_TEXT_INSET } from "@/components/PreviewBand";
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
      <div className="mb-2 grid grid-cols-[auto_fit-content(30%)_minmax(0,1fr)_auto] divide-y divide-border">
        {ids.map((id) => {
          const item = byId.get(id);
          return (
            <button
              key={id}
              type="button"
              onClick={() => navigateToWorkItem({ organizationId: pr.organizationId, workItemId: id })}
              className={`col-span-4 grid min-w-0 grid-cols-subgrid items-center gap-x-2 py-1 pr-1.5 text-left text-xs hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring ${PREVIEW_TEXT_INSET}`}
              title={item ? `${item.title} — open in Work Items` : `Open work item ${id} in Work Items`}
            >
              <span className="font-mono text-2xs text-link">#{id}</span>
              <span className="flex min-w-0">
                {item?.workItemType ? <WorkItemTypeBadge type={item.workItemType} /> : null}
              </span>
              <span className="truncate">{item?.title}</span>
              {item?.state ? <WorkItemStatePill state={item.state} /> : <span />}
            </button>
          );
        })}
      </div>
    </PrPreviewSection>
  );
}
