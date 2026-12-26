import type { QueryClient, QueryKey } from "@tanstack/react-query";
import {
  getWorkItemPreview,
  getWorkItemSummaries,
  type GetWorkItemPreviewInput,
  type WorkItemPreview,
} from "@/lib/azdoCommands";

/**
 * Reads the preview kept under `queryKey`. The first time it comes without the
 * titles of its related items: they need a second round trip, which the item
 * itself would have to wait for. They are added to the cached preview after.
 */
export async function loadWorkItemPreview(
  queryClient: QueryClient,
  queryKey: QueryKey,
  input: GetWorkItemPreviewInput,
): Promise<WorkItemPreview> {
  // One that is shown already keeps its titles until everything is read anew.
  if (queryClient.getQueryData(queryKey) !== undefined) return getWorkItemPreview(input);
  const preview = await getWorkItemPreview({ ...input, deferRelationTitles: true });
  const ids = [...new Set(preview.relations.filter((relation) => relation.title === null).map((relation) => relation.id))];
  if (ids.length === 0) return preview;
  // Not before the query has stored the preview.
  window.setTimeout(() => void addTitles(queryClient, queryKey, preview, ids), 0);
  return { ...preview, relationTitlesPending: true };
}

async function addTitles(queryClient: QueryClient, queryKey: QueryKey, preview: WorkItemPreview, ids: number[]) {
  // Without the titles the ids still work as links.
  const items = await getWorkItemSummaries({ organizationId: preview.organizationId, ids }).catch(() => []);
  const byId = new Map(items.map((item) => [item.id, item]));
  const state = queryClient.getQueryState(queryKey);
  queryClient.setQueryData(
    queryKey,
    (current: WorkItemPreview | undefined) => current && {
      ...current,
      relationTitlesPending: false,
      relations: current.relations.map((relation) => {
        const item = byId.get(relation.id);
        if (!item || relation.title !== null) return relation;
        return { ...relation, title: item.title, state: item.state, workItemType: item.workItemType, webUrl: item.webUrl ?? relation.webUrl };
      }),
    },
    // The titles make the rest no newer than it is.
    { updatedAt: state?.dataUpdatedAt },
  );
  if (state?.isInvalidated) void queryClient.invalidateQueries({ queryKey, exact: true, refetchType: "none" });
}
