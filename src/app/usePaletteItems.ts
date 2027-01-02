import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { commandErrorMessage, searchLocalIndex, type SearchLocalResult } from "@/lib/azdoCommands";
import { loadRecentPaletteEntries } from "@/lib/recentItems";
import { useActiveOrganization } from "@/lib/useActiveConnection";
import {
  fromPullRequest,
  fromRecent,
  fromWorkItem,
  joinBatches,
  matchesQuery,
  PALETTE_RECENT_LIMIT,
  rankItems,
  type PaletteItem,
  type PaletteUser,
} from "./paletteItems";
import { usePaletteItemSearch } from "./usePaletteItemSearch";

type ItemKind = "workItems" | "pullRequests";

/** Enough to rank the user's own items before the list is cut. */
const LOCAL_LIMIT_PER_KIND = 100;

function itemsOf(result: Pick<SearchLocalResult, "workItems" | "pullRequests"> | undefined, user: PaletteUser) {
  return {
    workItems: (result?.workItems ?? []).map((item) => fromWorkItem(item, user)),
    pullRequests: (result?.pullRequests ?? []).map((pr) => fromPullRequest(pr, user)),
  };
}

/**
 * The palette's work items and pull requests: the ones opened lately and the
 * synced ones at once, then what Azure DevOps finds, below them.
 */
export function usePaletteItems({ open, kind, query, liveQuery, searchable }: {
  open: boolean;
  /** Only this kind; both without one. */
  kind: ItemKind | null;
  /** What is typed right now, without the prefix. */
  query: string;
  /** `query` once typing rests, or null until then. */
  liveQuery: string | null;
  /** False for input that is not a search for items (`>`, `wiki:`, a pasted link…). */
  searchable: boolean;
}) {
  const organization = useActiveOrganization().data;
  const organizationId = organization?.id ?? "";
  const user = useMemo<PaletteUser>(
    () => organization && {
      displayName: organization.authenticatedUserDisplayName,
      uniqueName: organization.authenticatedUserUniqueName,
    },
    [organization],
  );
  const isId = /^\d+$/.test(query);
  const longEnough = isId || query.length >= 2;
  const enabled = open && searchable && !!organizationId;
  const searching = enabled && longEnough;

  const recent = useMemo(
    () => (enabled ? loadRecentPaletteEntries(false) : [])
      .filter((entry) => entry.organizationId === organizationId)
      .map(fromRecent),
    [enabled, organizationId],
  );

  const local = useQuery({
    queryKey: ["paletteLocal", organizationId, query],
    queryFn: () => searchLocalIndex({ organizationId, query, limitPerKind: LOCAL_LIMIT_PER_KIND }),
    enabled: searching,
    staleTime: 10_000,
    retry: false,
    // Keeps the rows that still match while the next letter is looked up.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === organizationId ? previous : undefined,
  });
  const localSettled = local.isError || (local.isSuccess && !local.isPlaceholderData);

  const live = usePaletteItemSearch({
    organizationId,
    kind,
    query: liveQuery ?? "",
    enabled: searching && liveQuery === query,
  });

  const items = useMemo<PaletteItem[]>(() => {
    if (!searching) return [];
    const wanted = (item: PaletteItem) => kind === null || item.kind === kind;
    const recentKeys = recent.map((item) => item.key);
    const near = itemsOf(local.data, user);
    const first = joinBatches(
      [recent, near.workItems, near.pullRequests].map((batch) =>
        batch.filter((item) => wanted(item) && matchesQuery(item, query))),
      Infinity,
    );
    const batches = [rankItems(first, query, recentKeys)];
    if (localSettled && live.data) {
      const far = itemsOf(live.data, user);
      const rows = [far.workItems, far.pullRequests].map((batch) => rankItems(batch, query, recentKeys));
      // A number can be the ID of either kind, and the exact match goes first.
      if (far.pullRequests.some((item) => String(item.id) === query) &&
          !far.workItems.some((item) => String(item.id) === query)) rows.reverse();
      batches.push(...rows);
    }
    return joinBatches(batches);
  }, [searching, kind, query, recent, local.data, localSettled, live.data, user]);

  // The list of recent items does not keep their state, which changes; the
  // synced copy has the current one.
  const shownRecent = useMemo(
    () => (enabled && kind === null && !longEnough
      ? recent.filter((item) => !query || matchesQuery(item, query)).slice(0, PALETTE_RECENT_LIMIT)
      : []),
    [enabled, kind, longEnough, recent, query],
  );
  const recentIds = [...new Set(shownRecent.map((item) => String(item.id)))];
  const recentDetails = useQuery({
    queryKey: ["paletteRecent", organizationId, recentIds],
    queryFn: () => Promise.all(recentIds.map((id) => searchLocalIndex({ organizationId, query: id, limitPerKind: 5 }))),
    enabled: recentIds.length > 0,
    staleTime: 10_000,
    retry: false,
  });
  const recentItems = useMemo(() => {
    const known = (recentDetails.data ?? []).flatMap((result) => {
      const found = itemsOf(result, user);
      return [...found.workItems, ...found.pullRequests];
    });
    return shownRecent.map((item) => known.find((other) => other.key === item.key) ?? item);
  }, [shownRecent, recentDetails.data, user]);

  return {
    items,
    recentItems,
    searching,
    pending: searching && (!localSettled || liveQuery !== query || live.isFetching),
    warnings: [
      ...(searching && local.error ? [`Synced items: ${commandErrorMessage(local.error)}`] : []),
      ...(live.data?.warnings ?? []),
    ],
    /** The Search view can look for the same items; GitHub connections have no search. */
    canSearchView: organization?.providerKind !== "github",
    error: live.error,
  };
}
