import { useEffect, useState } from "react";
import { useQueries, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { ChevronDown, ChevronUp } from "lucide-react";
import {
  commandErrorMessage,
  type ReviewPullRequestSummary,
  type WorkItemPreview,
  type WorkItemSummary,
} from "@/lib/azdoCommands";
import { focusPrimaryGrid, isEditableTarget } from "@/lib/utils";
import { ErrorState, LoadingState, PreviewEmptyState } from "@/components/StateDisplay";
import { WorkItemPreviewPanel } from "@/features/work-items/WorkItemPreviewPanel";
import { useLinkedWorkItemIds } from "./useLinkedWorkItemIds";
import { useLinkedWorkItemSummaries } from "./useLinkedWorkItemSummaries";
import { loadWorkItemPreview } from "@/features/work-items/loadWorkItemPreview";
import { workItemQueryKeys } from "@/features/work-items/queryKeys";
import { WorkItemStatePill, WorkItemTypeBadge } from "@/features/work-items/WorkItemBadges";

export const LINKED_WORK_ITEMS_PANEL_ID = "linkedWorkItems";
const CHOOSER_ATTR = "data-linked-work-item-chooser";

function summaryFor(
  pr: ReviewPullRequestSummary,
  id: number,
  preview: WorkItemPreview | undefined,
): WorkItemSummary {
  return {
    organizationId: pr.organizationId,
    projectId: preview?.projectId ?? pr.projectId,
    projectName: preview?.projectName ?? "",
    id,
    title: preview?.title ?? "",
    workItemType: preview?.workItemType ?? null,
    state: preview?.state ?? null,
    assignedTo: preview?.assignedTo ?? null,
    changedDate: preview?.changedDate ?? null,
    webUrl: preview?.webUrl ?? null,
    tags: preview?.tags ?? null,
    extraFields: [],
    depth: null,
    hasActivePullRequest: false,
    hasDraftPullRequest: false,
  };
}

export function LinkedWorkItemsPanel({ pr }: { pr: ReviewPullRequestSummary }) {
  const queryClient = useQueryClient();
  const { ids, loading, error } = useLinkedWorkItemIds(pr);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const activeId = selectedId !== null && ids.includes(selectedId) ? selectedId : (ids[0] ?? null);

  // Only the item shown is read in full; the chooser needs the title, type and state.
  const summaries = useLinkedWorkItemSummaries(pr.organizationId, ids);
  const previewQueries = useQueries({
    queries: ids.map((id) => ({
      queryKey: workItemQueryKeys.preview(pr.organizationId, pr.projectId, id, ""),
      queryFn: ({ queryKey }: { queryKey: QueryKey }) =>
        loadWorkItemPreview(queryClient, queryKey, {
          organizationId: pr.organizationId,
          projectId: pr.projectId,
          workItemId: id,
        }),
      staleTime: 30_000,
      enabled: id === activeId,
    })),
  });
  const previews = new Map<number, WorkItemPreview | undefined>(
    ids.map((id, index) => [id, previewQueries[index]?.data]),
  );

  // A different PR starts over on its first work item.
  useEffect(() => setSelectedId(null), [pr.organizationId, pr.repositoryId, pr.pullRequestId]);

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} />;
  if (activeId === null) return <PreviewEmptyState message="No linked work items." />;

  const activeIndex = ids.indexOf(activeId);
  const activeQuery = previewQueries[activeIndex];
  const activePreview = previews.get(activeId);

  function returnToGrid(event: React.KeyboardEvent) {
    event.preventDefault();
    event.stopPropagation();
    // Several rows can be selected. Only the keyboard cursor has tabindex 0.
    const row = document.querySelector<HTMLElement>('[data-primary-grid="true"] [role="row"][tabindex="0"]');
    if (row) row.focus();
    else focusPrimaryGrid();
  }

  function handleChooserKeyDown(event: React.KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape" || (event.key === "ArrowUp" && !event.shiftKey && activeIndex === 0)) {
      returnToGrid(event);
      return;
    }
    let next = activeIndex;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") next = Math.min(ids.length - 1, activeIndex + 1);
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = Math.max(0, activeIndex - 1);
    else return;
    // Keep the arrows inside the chooser so the underlying grid stays put.
    event.preventDefault();
    event.stopPropagation();
    setSelectedId(ids[next]);
    event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  }

  return (
    <div data-linked-work-items="true" className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-card">
      {ids.length > 1 ? (
        <div
          role="radiogroup"
          aria-label="Linked work items"
          {...{ [CHOOSER_ATTR]: "true" }}
          onKeyDown={handleChooserKeyDown}
          className="grid max-h-32 shrink-0 grid-cols-[auto_fit-content(30%)_minmax(0,1fr)_auto] overflow-y-auto border-b border-border"
        >
          {ids.map((id) => {
            const item = previews.get(id) ?? summaries.byId.get(id);
            const checked = id === activeId;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={checked ? 0 : -1}
                onClick={() => setSelectedId(id)}
                className={`col-span-4 grid grid-cols-subgrid items-center gap-x-2 px-3 py-1 text-left text-xs focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring ${
                  checked ? "bg-secondary font-medium" : "hover:bg-secondary/60"
                }`}
              >
                <span className="font-mono text-2xs text-link">#{id}</span>
                <span className="flex min-w-0">
                  {item?.workItemType ? <WorkItemTypeBadge type={item.workItemType} /> : null}
                </span>
                <span className="truncate">{item?.title ?? (summaries.loading ? "Loading…" : "")}</span>
                {item?.state ? <WorkItemStatePill state={item.state} /> : <span />}
              </button>
            );
          })}
        </div>
      ) : null}
      <div
        className="min-h-0 flex-1"
        onKeyDownCapture={(event) => {
          // The preview stops arrow keys before they bubble. Leave its editors
          // and menus in charge of their own navigation.
          if (event.key !== "ArrowUp" || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
          if (event.target instanceof HTMLElement && event.target.matches('[data-primary-preview="true"]')) {
            returnToGrid(event);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.defaultPrevented && !isEditableTarget(event.target)) {
            returnToGrid(event);
          }
        }}
      >
        <WorkItemPreviewPanel
          customPreviewFields={[]}
          onCustomPreviewFieldsChange={() => undefined}
          preview={activePreview ?? null}
          previewError={activeQuery?.isError ? commandErrorMessage(activeQuery.error) : null}
          previewLoading={activeQuery?.isLoading ?? false}
          selectedItem={summaryFor(pr, activeId, activePreview)}
        />
      </div>
    </div>
  );
}

function LinkedCount({ pr, onEmptyChange }: { pr: ReviewPullRequestSummary; onEmptyChange?: (empty: boolean) => void }) {
  const { ids, loading, settled, error } = useLinkedWorkItemIds(pr);
  const empty = ids.length === 0 && !error;
  useEffect(() => {
    // Not "empty" before the AB# mentions are in, or the pane folds and reopens.
    if (!empty || settled) onEmptyChange?.(empty);
  }, [settled, empty, onEmptyChange]);
  return loading ? null : <span className="tabular-nums">({ids.length})</span>;
}

/** Fold/unfold control shown in the Work Items dock's tab strip. */
export function LinkedWorkItemsToggle({
  pr,
  collapsed,
  onToggle,
  onEmptyChange,
}: {
  pr: ReviewPullRequestSummary | null;
  collapsed: boolean;
  onToggle: () => void;
  onEmptyChange?: (empty: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      aria-label={collapsed ? "Show linked work items" : "Hide linked work items"}
      title={collapsed ? "Show linked work items (t)" : "Hide linked work items (↑ from first item returns to PRs)"}
      className="flex h-4 items-center gap-1 rounded px-1 text-2xs text-muted-foreground hover:bg-secondary hover:text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
    >
      {pr ? <LinkedCount pr={pr} onEmptyChange={onEmptyChange} /> : null}
      {collapsed ? <ChevronUp className="h-3 w-3" aria-hidden="true" /> : <ChevronDown className="h-3 w-3" aria-hidden="true" />}
      {collapsed ? "Show" : "Hide"}
    </button>
  );
}

/** Focuses the chooser (or the panel itself when there is a single item). */
export function focusLinkedWorkItems(): boolean {
  const target =
    document.querySelector<HTMLElement>(`[${CHOOSER_ATTR}] [aria-checked='true']`) ??
    document.querySelector<HTMLElement>("[data-linked-work-items] [tabindex], [data-linked-work-items] button");
  if (!target || !target.getClientRects().length) return false;
  target.focus({ preventScroll: true });
  return document.activeElement === target;
}
