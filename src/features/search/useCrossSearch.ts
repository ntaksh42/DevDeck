import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  commandErrorMessage,
  listWorkItemProjects,
  searchAll,
  searchCode,
  searchLocalIndex,
  searchWiki,
  type Organization,
} from "@/lib/azdoCommands";
import { parsePaletteUrl } from "@/lib/paletteUrl";
import { formatPrNumber } from "@/lib/prNumber";
import {
  canRunSearch,
  hasAuthorOrDateFilter,
  type SearchFilters,
  type SearchResultItem,
  type SearchScope,
} from "./searchTypes";

const RESULT_LIMIT = 50;

export function useCrossSearch({
  organizationId,
  organizations,
  scope,
  debouncedDraft,
  submittedQuery,
  submittedFilters,
}: {
  organizationId: string;
  organizations: Organization[];
  scope: SearchScope;
  debouncedDraft: string;
  submittedQuery: string;
  submittedFilters: SearchFilters;
}) {
  const projectsQuery = useQuery({
    queryKey: ["workItemProjects", organizationId],
    queryFn: () => listWorkItemProjects({ organizationId }),
    enabled: !!organizationId,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const cleanQuery = submittedQuery.trim().replace(/^#(?=\d+$)/, "");
  const pastedUrl = useMemo(
    () => parsePaletteUrl(cleanQuery, organizations),
    [cleanQuery, organizations],
  );
  const queryReady = !!organizationId && !pastedUrl && canRunSearch(cleanQuery, submittedFilters);
  const localQueryText = (debouncedDraft || submittedQuery).trim().replace(/^#(?=\d+$)/, "");
  const remoteMatchesCurrent = localQueryText === cleanQuery;
  const localReady =
    !!organizationId &&
    !parsePaletteUrl(localQueryText, organizations) &&
    canRunSearch(localQueryText, submittedFilters) &&
    (scope === "all" || scope === "pullRequests" || scope === "workItems");
  const authorOrDateFiltered = hasAuthorOrDateFilter(submittedFilters);
  const wikiInScope = queryReady && cleanQuery.length >= 2 && (scope === "all" || scope === "wiki");
  const codeInScope = queryReady && cleanQuery.length >= 2 && (scope === "all" || scope === "code");
  const wikiSkippedForFilters = wikiInScope && authorOrDateFiltered;
  const codeSkippedForFilters = codeInScope && authorOrDateFiltered;
  const prEnabled = queryReady && (scope === "all" || scope === "pullRequests");
  const wiEnabled = queryReady && (scope === "all" || scope === "workItems");
  const wikiEnabled = wikiInScope && !authorOrDateFiltered;
  const codeEnabled = codeInScope && !authorOrDateFiltered;
  const projectFilter = submittedFilters.projectName.trim() || undefined;
  const projectArray = projectFilter ? [projectFilter] : undefined;

  const localQuery = useQuery({
    queryKey: ["crossSearch", "local", organizationId, localQueryText, submittedFilters],
    queryFn: () =>
      searchLocalIndex({
        organizationId,
        query: localQueryText,
        limitPerKind: RESULT_LIMIT,
        projectName: projectFilter,
        prStatuses: submittedFilters.prStatuses,
        wiState: submittedFilters.wiState.trim() || undefined,
        createdBy: submittedFilters.createdBy.trim() || undefined,
        fromDate: submittedFilters.fromDate || undefined,
        toDate: submittedFilters.toDate || undefined,
      }),
    enabled: localReady,
    staleTime: 10_000,
    retry: false,
  });

  const prQuery = useQuery({
    queryKey: ["crossSearch", "pullRequests", organizationId, cleanQuery, submittedFilters],
    queryFn: () =>
      searchAll({
        organizationId,
        query: cleanQuery,
        kind: "pullRequests",
        limitPerKind: RESULT_LIMIT,
        projectName: projectFilter,
        prStatuses: submittedFilters.prStatuses,
        createdBy: submittedFilters.createdBy.trim() || undefined,
        fromDate: submittedFilters.fromDate || undefined,
        toDate: submittedFilters.toDate || undefined,
      }),
    enabled: prEnabled,
    staleTime: 15_000,
    retry: false,
  });

  const wiQuery = useQuery({
    queryKey: ["crossSearch", "workItems", organizationId, cleanQuery, submittedFilters],
    queryFn: () =>
      searchAll({
        organizationId,
        query: cleanQuery,
        kind: "workItems",
        limitPerKind: RESULT_LIMIT,
        projectName: projectFilter,
        wiState: submittedFilters.wiState.trim() || undefined,
        createdBy: submittedFilters.createdBy.trim() || undefined,
        fromDate: submittedFilters.fromDate || undefined,
        toDate: submittedFilters.toDate || undefined,
      }),
    enabled: wiEnabled,
    staleTime: 15_000,
    retry: false,
  });

  const wikiQuery = useQuery({
    queryKey: ["crossSearch", "wiki", organizationId, cleanQuery, projectFilter],
    queryFn: () =>
      searchWiki({
        organizationId,
        query: cleanQuery,
        top: RESULT_LIMIT,
        project: projectArray,
      }),
    enabled: wikiEnabled,
    staleTime: 30_000,
    retry: false,
  });

  const codeQuery = useQuery({
    queryKey: ["crossSearch", "code", organizationId, cleanQuery, projectFilter],
    queryFn: () =>
      searchCode({
        organizationId,
        query: cleanQuery,
        top: RESULT_LIMIT,
        project: projectArray,
      }),
    enabled: codeEnabled,
    staleTime: 30_000,
    retry: false,
  });

  const prItems = useMemo<SearchResultItem[]>(() => {
    const merged: SearchResultItem[] = [];
    const seen = new Set<string>();
    const pushPr = (
      pr: NonNullable<typeof prQuery.data>["pullRequests"][number],
      cached: boolean,
    ) => {
      const key = `pr:${pr.organizationId}:${pr.repositoryId}:${pr.pullRequestId}`;
      if (seen.has(key)) return;
      seen.add(key);
      merged.push({
        kind: "pullRequests",
        key,
        title: `${formatPrNumber(pr.pullRequestId)} ${pr.title}`,
        subtitle: `${pr.projectName} / ${pr.repositoryName} · ${pr.createdBy ?? "Unknown"}`,
        badge: pr.isDraft ? "Draft" : pr.status ? pr.status.charAt(0).toUpperCase() + pr.status.slice(1) : "Active",
        date: pr.creationDate,
        webUrl: pr.webUrl ?? null,
        cached,
        data: pr,
      });
    };
    if (remoteMatchesCurrent) {
      for (const pr of prQuery.data?.pullRequests ?? []) pushPr(pr, false);
    }
    for (const pr of localQuery.data?.pullRequests ?? []) pushPr(pr, true);
    return merged;
  }, [localQuery.data, prQuery.data, remoteMatchesCurrent]);

  const wiItems = useMemo<SearchResultItem[]>(() => {
    const merged: SearchResultItem[] = [];
    const seen = new Set<string>();
    const pushWi = (
      wi: NonNullable<typeof wiQuery.data>["workItems"][number],
      cached: boolean,
    ) => {
      const key = `wi:${wi.organizationId}:${wi.id}`;
      if (seen.has(key)) return;
      seen.add(key);
      merged.push({
        kind: "workItems",
        key,
        title: `#${wi.id} ${wi.title}`,
        subtitle: `${wi.projectName} · ${wi.workItemType} · ${wi.assignedTo ?? "Unassigned"}`,
        badge: wi.state ?? "—",
        date: wi.changedDate ?? null,
        webUrl: wi.webUrl ?? null,
        cached,
        data: wi,
      });
    };
    if (remoteMatchesCurrent) {
      for (const wi of wiQuery.data?.workItems ?? []) pushWi(wi, false);
    }
    for (const wi of localQuery.data?.workItems ?? []) pushWi(wi, true);
    return merged;
  }, [localQuery.data, remoteMatchesCurrent, wiQuery.data]);

  const wikiItems = useMemo<SearchResultItem[]>(
    () =>
      remoteMatchesCurrent && !authorOrDateFiltered
        ? (wikiQuery.data?.results ?? []).map((hit) => ({
            kind: "wiki",
            key: `wiki:${hit.projectId}:${hit.wikiId}:${hit.pagePath}`,
            title: hit.pagePath,
            subtitle: `${hit.projectName} / ${hit.wikiName}`,
            badge: "Wiki",
            date: null,
            webUrl: hit.webUrl,
            data: hit,
          }))
        : [],
    [authorOrDateFiltered, remoteMatchesCurrent, wikiQuery.data],
  );

  const codeItems = useMemo<SearchResultItem[]>(
    () =>
      remoteMatchesCurrent && !authorOrDateFiltered
        ? (codeQuery.data?.results ?? []).map((hit) => ({
            kind: "code",
            key: `code:${hit.projectName}:${hit.repositoryName}:${hit.path}`,
            title: hit.fileName,
            subtitle: `${hit.projectName} / ${hit.repositoryName}${hit.path}`,
            badge: "Code",
            date: null,
            webUrl: hit.webUrl,
            data: hit,
          }))
        : [],
    [authorOrDateFiltered, codeQuery.data, remoteMatchesCurrent],
  );

  const counts: Record<SearchScope, number> = {
    all: prItems.length + wiItems.length + wikiItems.length + codeItems.length,
    pullRequests: prItems.length,
    workItems: wiItems.length,
    wiki: wikiItems.length,
    code: codeItems.length,
  };

  const visibleItems = useMemo(() => {
    if (scope === "pullRequests") return prItems;
    if (scope === "workItems") return wiItems;
    if (scope === "wiki") return wikiItems;
    if (scope === "code") return codeItems;
    return [...prItems, ...wiItems, ...wikiItems, ...codeItems];
  }, [codeItems, prItems, scope, wiItems, wikiItems]);

  const warnings = useMemo(() => {
    if (!remoteMatchesCurrent) return [];
    const list: string[] = [];
    if (scope === "all" || scope === "pullRequests") list.push(...(prQuery.data?.warnings ?? []));
    if (scope === "all" || scope === "workItems") list.push(...(wiQuery.data?.warnings ?? []));
    if (wikiSkippedForFilters && codeSkippedForFilters) {
      list.push("Wiki and Code search do not support Created by or date filters.");
    } else if (wikiSkippedForFilters) {
      list.push("Wiki search does not support Created by or date filters.");
    } else if (codeSkippedForFilters) {
      list.push("Code search does not support Created by or date filters.");
    }
    if (wikiEnabled && wikiQuery.data?.notice) list.push(wikiQuery.data.notice);
    if (codeEnabled && codeQuery.data?.notice) list.push(codeQuery.data.notice);
    if (scope === "all" && localReady && localQuery.isError) list.push(`Local: ${commandErrorMessage(localQuery.error)}`);
    if (scope === "all" && wikiEnabled && wikiQuery.isError) list.push(`Wiki: ${commandErrorMessage(wikiQuery.error)}`);
    if (scope === "all" && codeEnabled && codeQuery.isError) list.push(`Code: ${commandErrorMessage(codeQuery.error)}`);
    if (scope === "all" && prQuery.isError) list.push(`Pull Requests: ${commandErrorMessage(prQuery.error)}`);
    if (scope === "all" && wiQuery.isError) list.push(`Work Items: ${commandErrorMessage(wiQuery.error)}`);
    return [...new Set(list)];
  }, [
    codeEnabled,
    codeQuery,
    codeSkippedForFilters,
    localQuery,
    localReady,
    prQuery,
    remoteMatchesCurrent,
    scope,
    wiQuery,
    wikiEnabled,
    wikiQuery,
    wikiSkippedForFilters,
  ]);

  const activeQueries = [
    ...(localReady ? [localQuery] : []),
    ...(remoteMatchesCurrent && prEnabled ? [prQuery] : []),
    ...(remoteMatchesCurrent && wiEnabled ? [wiQuery] : []),
    ...(remoteMatchesCurrent && wikiEnabled ? [wikiQuery] : []),
    ...(remoteMatchesCurrent && codeEnabled ? [codeQuery] : []),
  ];
  const allFailed = activeQueries.length > 0 && activeQueries.every((query) => query.isError);

  const singleError = allFailed
    ? activeQueries.length === 1
      ? commandErrorMessage(activeQueries[0]!.error)
      : "All searches failed."
    : !remoteMatchesCurrent
      ? null
      : scope === "pullRequests" && prQuery.isError
        ? commandErrorMessage(prQuery.error)
        : scope === "workItems" && wiQuery.isError
          ? commandErrorMessage(wiQuery.error)
          : scope === "wiki" && wikiEnabled && wikiQuery.isError
            ? commandErrorMessage(wikiQuery.error)
            : scope === "code" && codeEnabled && codeQuery.isError
              ? commandErrorMessage(codeQuery.error)
              : null;

  const isFetching = activeQueries.some((query) => query.isFetching);

  function retryActive() {
    if (localReady) void localQuery.refetch();
    if (remoteMatchesCurrent && prEnabled) void prQuery.refetch();
    if (remoteMatchesCurrent && wiEnabled) void wiQuery.refetch();
    if (remoteMatchesCurrent && wikiEnabled) void wikiQuery.refetch();
    if (remoteMatchesCurrent && codeEnabled) void codeQuery.refetch();
  }

  return {
    projects: projectsQuery.data ?? [],
    counts,
    visibleItems,
    warnings,
    singleError,
    isFetching,
    hasSearched: remoteMatchesCurrent ? queryReady || localReady : localReady,
    retryActive,
  };
}
