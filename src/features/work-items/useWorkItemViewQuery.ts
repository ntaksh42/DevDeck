import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getCachedWorkItemQuery, runWorkItemQuery } from '@/lib/azdoCommands';
import { whenSettled } from '@/lib/settledFetch';
import { workItemQueryKeys } from './queryKeys';
import type { WorkItemQueryView } from './workItemViewsStorage';

type Options = {
  organizationId?: string;
  view: WorkItemQueryView | null;
  projectId: string;
  extraColumns: string[];
};

/**
 * Runs the selected view's WIQL. Until the first answer arrives, the rows this
 * query returned last time (persisted in SQLite, so they survive a restart)
 * are shown as placeholder data, and `dataUpdatedAt` reports when they were fetched.
 */
export function useWorkItemViewQuery({ organizationId, view, projectId, extraColumns }: Options) {
  const queryClient = useQueryClient();
  const keyInput = {
    organizationId,
    viewId: view?.id,
    projectId,
    wiql: view?.wiql,
    limit: view?.limit,
    extraFieldsSignature: extraColumns.join('|'),
  };
  const commandInput = view
    ? { organizationId, projectId, wiql: view.wiql, limit: view.limit, extraFields: extraColumns }
    : null;
  const enabled = !!view && !!organizationId && !!projectId && !!view.wiql.trim();
  const cacheKey = workItemQueryKeys.queryViewCache(keyInput);
  const queryKey = workItemQueryKeys.queryView(keyInput);

  const cached = useQuery({
    queryKey: cacheKey,
    queryFn: () => getCachedWorkItemQuery(commandInput!),
    enabled,
    staleTime: Infinity,
    retry: false,
  });
  const cachedItems = cached.data?.items;

  const query = useQuery({
    queryKey,
    queryFn: async (context) => {
      await whenSettled({ list: "work-item-view", id: view?.id }, context);
      const items = await runWorkItemQuery(commandInput!);
      // Keep the persisted copy in step so a later placeholder is never older
      // than what this session already showed.
      queryClient.setQueryData(cacheKey, { items, fetchedAt: new Date().toISOString() });
      return items;
    },
    enabled,
    staleTime: 5 * 60_000,
    retry: false,
    // Only the final key element (extra columns) may change while reusing rows.
    // A change to the query or its organization must use the new key's cache.
    placeholderData: (previous, previousQuery) =>
      queryKey.slice(0, -1).every((part, index) => part === previousQuery?.queryKey[index])
        ? previous ?? cachedItems
        : cachedItems,
    refetchInterval: view?.refreshIntervalSec ? view.refreshIntervalSec * 1000 : false,
  });

  // Placeholder rows vanish once the query fails. Keep the persisted ones next
  // to the error, as a failed refetch keeps the rows of this session.
  const data = query.data ?? (query.isError ? cachedItems : undefined);
  const showingCached =
    (query.isPlaceholderData || query.isError) && !!cachedItems && data === cachedItems;
  const dataUpdatedAt = showingCached
    ? Date.parse(cached.data!.fetchedAt) || undefined
    : query.dataUpdatedAt;
  return { query, data, dataUpdatedAt };
}
