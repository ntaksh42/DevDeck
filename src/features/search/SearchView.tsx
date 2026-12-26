import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Clock, Search, X } from "lucide-react";
import {
  commandErrorMessage,
  listWorkItemProjects,
  searchAll,
  searchCode,
  searchWiki,
  type Organization,
} from "@/lib/azdoCommands";
import { navigateToWorkItem } from "@/lib/crossLinks";
import { openLinkedDiff } from "@/features/pull-requests/diff-review/openPrDiffReview";
import { openWikiPagePreview } from "@/features/wiki/wikiPreviewEvents";
import { parsePaletteUrl } from "@/app/paletteUrl";
import { openExternalUrl } from "@/lib/openExternal";
import { useActiveOrganizationId } from "@/lib/useActiveConnection";
import { formatPrNumber } from "@/lib/prNumber";
import { pushToast } from "@/lib/toast";
import { SearchFiltersBar } from "./SearchFiltersBar";
import { SearchPreviewPane } from "./SearchPreviewPane";
import { SearchResultsList } from "./SearchResultsList";
import {
  loadSearchHistory,
  recordSearchHistory,
  type SearchHistoryEntry,
} from "./searchHistory";
import {
  canRunSearch,
  DEFAULT_SEARCH_FILTERS,
  type SearchFilters,
  type SearchResultItem,
  type SearchScope,
} from "./searchTypes";

const RESULT_LIMIT = 50;

export function SearchView({ organizations }: { organizations: Organization[] }) {
  const activeOrganizationId = useActiveOrganizationId();
  const [selectedOrgId, setSelectedOrgId] = useState("");
  const organizationId = organizations.some((org) => org.id === selectedOrgId)
    ? selectedOrgId
    : activeOrganizationId || organizations[0]?.id || "";
  const [draftQuery, setDraftQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>("all");
  const [filters, setFilters] = useState<SearchFilters>(DEFAULT_SEARCH_FILTERS);
  const [submittedFilters, setSubmittedFilters] = useState<SearchFilters>(DEFAULT_SEARCH_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [history, setHistory] = useState<SearchHistoryEntry[]>(loadSearchHistory);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const historyMenuRef = useRef<HTMLDivElement>(null);
  const focusListRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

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
  const projectFilter = submittedFilters.projectName.trim() || undefined;
  const projectArray = projectFilter ? [projectFilter] : undefined;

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
    enabled: queryReady && (scope === "all" || scope === "pullRequests"),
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
    enabled: queryReady && (scope === "all" || scope === "workItems"),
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
    enabled: queryReady && cleanQuery.length >= 2 && (scope === "all" || scope === "wiki"),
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
    enabled: queryReady && cleanQuery.length >= 2 && (scope === "all" || scope === "code"),
    staleTime: 30_000,
    retry: false,
  });

  const prItems = useMemo<SearchResultItem[]>(
    () =>
      (prQuery.data?.pullRequests ?? []).map((pr) => ({
        kind: "pullRequests",
        key: `pr:${pr.organizationId}:${pr.repositoryId}:${pr.pullRequestId}`,
        title: `${formatPrNumber(pr.pullRequestId)} ${pr.title}`,
        subtitle: `${pr.projectName} / ${pr.repositoryName} · ${pr.createdBy ?? "Unknown"}`,
        badge: pr.isDraft ? "Draft" : pr.status,
        date: pr.creationDate,
        webUrl: pr.webUrl ?? null,
        data: pr,
      })),
    [prQuery.data],
  );

  const wiItems = useMemo<SearchResultItem[]>(
    () =>
      (wiQuery.data?.workItems ?? []).map((wi) => ({
        kind: "workItems",
        key: `wi:${wi.organizationId}:${wi.id}`,
        title: `#${wi.id} ${wi.title}`,
        subtitle: `${wi.projectName} · ${wi.workItemType} · ${wi.assignedTo ?? "Unassigned"}`,
        badge: wi.state ?? "—",
        date: wi.changedDate ?? null,
        webUrl: wi.webUrl ?? null,
        data: wi,
      })),
    [wiQuery.data],
  );

  const wikiItems = useMemo<SearchResultItem[]>(
    () =>
      (wikiQuery.data?.results ?? []).map((hit) => ({
        kind: "wiki",
        key: `wiki:${hit.projectId}:${hit.wikiId}:${hit.pagePath}`,
        title: hit.pagePath,
        subtitle: `${hit.projectName} / ${hit.wikiName}`,
        badge: "Wiki",
        date: null,
        webUrl: hit.webUrl,
        data: hit,
      })),
    [wikiQuery.data],
  );

  const codeItems = useMemo<SearchResultItem[]>(
    () =>
      (codeQuery.data?.results ?? []).map((hit) => ({
        kind: "code",
        key: `code:${hit.projectName}:${hit.repositoryName}:${hit.path}`,
        title: hit.fileName,
        subtitle: `${hit.projectName} / ${hit.repositoryName}${hit.path}`,
        badge: "Code",
        date: null,
        webUrl: hit.webUrl,
        data: hit,
      })),
    [codeQuery.data],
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

  const selectedItem =
    visibleItems.find((item) => item.key === selectedKey) ?? visibleItems[0] ?? null;

  const warnings = useMemo(() => {
    const list: string[] = [];
    if (scope === "all" || scope === "pullRequests") list.push(...(prQuery.data?.warnings ?? []));
    if (scope === "all" || scope === "workItems") list.push(...(wiQuery.data?.warnings ?? []));
    if ((scope === "all" || scope === "wiki") && wikiQuery.data?.notice) list.push(wikiQuery.data.notice);
    if ((scope === "all" || scope === "code") && codeQuery.data?.notice) list.push(codeQuery.data.notice);
    if (scope === "all" && wikiQuery.isError) list.push(`Wiki: ${commandErrorMessage(wikiQuery.error)}`);
    if (scope === "all" && codeQuery.isError) list.push(`Code: ${commandErrorMessage(codeQuery.error)}`);
    if (scope === "all" && prQuery.isError) list.push(`Pull Requests: ${commandErrorMessage(prQuery.error)}`);
    if (scope === "all" && wiQuery.isError) list.push(`Work Items: ${commandErrorMessage(wiQuery.error)}`);
    return [...new Set(list)];
  }, [codeQuery, prQuery, scope, wiQuery, wikiQuery]);

  const singleError =
    scope === "pullRequests" && prQuery.isError
      ? commandErrorMessage(prQuery.error)
      : scope === "workItems" && wiQuery.isError
        ? commandErrorMessage(wiQuery.error)
        : scope === "wiki" && wikiQuery.isError
          ? commandErrorMessage(wikiQuery.error)
          : scope === "code" && codeQuery.isError
            ? commandErrorMessage(codeQuery.error)
            : null;

  const isFetching =
    (scope === "all" || scope === "pullRequests") && prQuery.isFetching ||
    (scope === "all" || scope === "workItems") && wiQuery.isFetching ||
    (scope === "all" || scope === "wiki") && wikiQuery.isFetching ||
    (scope === "all" || scope === "code") && codeQuery.isFetching;

  const submitSearch = useCallback(
    (rawText: string, nextScope: SearchScope = scope, nextFilters: SearchFilters = filters) => {
      const trimmed = rawText.trim();
      const parsed = parsePaletteUrl(trimmed, organizations);
      if (parsed) {
        if (parsed.kind === "workItem" && parsed.organizationId) {
          navigateToWorkItem({ workItemId: parsed.id, organizationId: parsed.organizationId });
          return;
        }
        if (parsed.kind === "pullRequest" && parsed.organizationId) {
          openLinkedDiff({ organizationId: parsed.organizationId, pullRequestId: parsed.id });
          return;
        }
        void openExternalUrl(parsed.url);
        return;
      }
      setSubmittedQuery(trimmed);
      setSubmittedFilters(nextFilters);
      setHistoryOpen(false);
      if (canRunSearch(trimmed, nextFilters)) {
        setHistory((current) =>
          recordSearchHistory(current, {
            query: trimmed,
            scope: nextScope,
            organizationId,
            ...nextFilters,
          }),
        );
      }
    },
    [filters, organizationId, organizations, scope],
  );

  const openItem = useCallback(
    (item: SearchResultItem) => {
      if (item.kind === "pullRequests") {
        openLinkedDiff({
          organizationId: item.data.organizationId,
          repositoryId: item.data.repositoryId,
          pullRequestId: item.data.pullRequestId,
        });
        return;
      }
      if (item.kind === "workItems") {
        navigateToWorkItem({
          organizationId: item.data.organizationId,
          workItemId: item.data.id,
          item: item.data,
        });
        return;
      }
      if (item.kind === "wiki") {
        openWikiPagePreview({ organizationId, hit: item.data });
        return;
      }
      void openExternalUrl(item.webUrl);
    },
    [organizationId],
  );

  const openExternal = useCallback((item: SearchResultItem) => {
    if (item.webUrl) void openExternalUrl(item.webUrl);
  }, []);

  const copyUrl = useCallback((item: SearchResultItem) => {
    if (!item.webUrl) return;
    void navigator.clipboard
      .writeText(item.webUrl)
      .then(() => pushToast("Link copied", undefined, 2500))
      .catch(() => pushToast("Could not copy link"));
  }, []);

  const retryActive = useCallback(() => {
    if (scope === "all" || scope === "pullRequests") void prQuery.refetch();
    if (scope === "all" || scope === "workItems") void wiQuery.refetch();
    if (scope === "all" || scope === "wiki") void wikiQuery.refetch();
    if (scope === "all" || scope === "code") void codeQuery.refetch();
  }, [codeQuery, prQuery, scope, wiQuery, wikiQuery]);

  function applyHistory(entry: SearchHistoryEntry) {
    setDraftQuery(entry.query);
    setSelectedOrgId(entry.organizationId);
    setScope(entry.scope);
    const nextFilters: SearchFilters = {
      projectName: entry.projectName,
      prStatuses: entry.prStatuses.length > 0 ? entry.prStatuses : ["active"],
      wiState: entry.wiState,
      createdBy: entry.createdBy,
      fromDate: entry.fromDate,
      toDate: entry.toDate,
    };
    setFilters(nextFilters);
    submitSearch(entry.query, entry.scope, nextFilters);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submitSearch(draftQuery);
        }}
        className="relative flex items-center gap-2 border-b border-border bg-card px-4 py-2.5"
      >
        <div className="relative flex min-w-0 flex-1 items-center">
          <Search className="pointer-events-none absolute left-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <input
            ref={inputRef}
            data-filter-input="true"
            type="search"
            aria-label="Search across Pull Requests, Work Items, Wiki, and Code"
            value={draftQuery}
            placeholder="Search Pull Requests, Work Items, Wiki, Code, #ID, or paste URL…"
            onFocus={() => setHistoryOpen(history.length > 0 && draftQuery.trim() === "")}
            onChange={(event) => {
              setDraftQuery(event.target.value);
              if (event.target.value.trim() !== "") setHistoryOpen(false);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" && historyOpen) {
                event.preventDefault();
                historyMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
              } else if (event.key === "ArrowDown" && !historyOpen && visibleItems.length > 0) {
                event.preventDefault();
                focusListRef.current?.();
              } else if (event.key === "Escape") {
                setHistoryOpen(false);
              }
            }}
            className="h-9 w-full rounded-md border border-input bg-field pl-9 pr-8 text-sm outline-none focus:ring-2 focus:ring-ring"
          />
          {draftQuery ? (
            <button
              type="button"
              aria-label="Clear search query"
              onClick={() => {
                setDraftQuery("");
                setSubmittedQuery("");
                inputRef.current?.focus();
              }}
              className="absolute right-2 rounded p-0.5 text-muted-foreground hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <button
          type="submit"
          className="h-9 shrink-0 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground outline-none hover:bg-primary/90 focus:ring-2 focus:ring-ring"
        >
          Search
        </button>

        {historyOpen && history.length > 0 ? (
          <div
            ref={historyMenuRef}
            role="menu"
            aria-label="Recent searches"
            onKeyDown={(event) => {
              const items = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
              );
              const idx = items.indexOf(document.activeElement as HTMLButtonElement);
              if (event.key === "ArrowDown") {
                event.preventDefault();
                items[(idx + 1) % items.length]?.focus();
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                if (idx <= 0) inputRef.current?.focus();
                else items[idx - 1]?.focus();
              } else if (event.key === "Escape") {
                event.preventDefault();
                setHistoryOpen(false);
                inputRef.current?.focus();
              }
            }}
            className="absolute left-4 right-24 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-md border border-border bg-card shadow-lg"
            style={{ "--surface": "var(--card)" } as React.CSSProperties}
          >
            {history.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="menuitem"
                onClick={() => applyHistory(entry)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-muted focus:bg-muted focus:outline-none"
              >
                <Clock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate font-medium">{entry.query || "(filters only)"}</span>
                <span className="ml-auto shrink-0 text-3xs text-muted-foreground">
                  {entry.scope}
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </form>

      <SearchFiltersBar
        scope={scope}
        onScopeChange={setScope}
        counts={counts}
        organizations={organizations}
        organizationId={organizationId}
        onOrganizationChange={(id) => setSelectedOrgId(id)}
        projects={projectsQuery.data ?? []}
        filters={filters}
        onFiltersChange={setFilters}
        filtersOpen={filtersOpen}
        onToggleFilters={() => setFiltersOpen((open) => !open)}
        onApplyFilters={() => submitSearch(draftQuery, scope, filters)}
        onResetFilters={() => {
          setFilters(DEFAULT_SEARCH_FILTERS);
          setSubmittedFilters(DEFAULT_SEARCH_FILTERS);
        }}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <SearchResultsList
          items={visibleItems}
          selectedKey={selectedItem?.key ?? null}
          onSelect={setSelectedKey}
          onOpen={openItem}
          onOpenExternal={openExternal}
          onCopyUrl={copyUrl}
          isFetching={isFetching}
          hasSearched={queryReady}
          warnings={warnings}
          error={singleError}
          onRetry={retryActive}
          focusListRef={focusListRef}
          onReturnToInput={() => inputRef.current?.focus()}
        />
        <SearchPreviewPane
          item={selectedItem}
          onOpen={openItem}
          onOpenExternal={openExternal}
          onCopyUrl={copyUrl}
        />
      </div>
    </div>
  );
}
