import { useCallback, useEffect, useRef, useState } from "react";
import { Clock, Search, X } from "lucide-react";
import type { Organization } from "@/lib/azdoCommands";
import { navigateToWorkItem, type NavigateSearchDetail } from "@/lib/crossLinks";
import { openLinkedDiff } from "@/features/pull-requests/diff-review/openPrDiffReview";
import { openWikiPagePreview } from "@/features/wiki/wikiPreviewEvents";
import { parsePaletteUrl } from "@/lib/paletteUrl";
import { openExternalUrl } from "@/lib/openExternal";
import { useActiveOrganizationId } from "@/lib/useActiveConnection";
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
  PR_STATUS_OPTIONS,
  type SearchFilters,
  type SearchResultItem,
  type SearchScope,
} from "./searchTypes";
import { useCrossSearch } from "./useCrossSearch";

/** `request`: a search to run, handed over by the command palette. */
export function SearchView({
  organizations,
  request = null,
  onRequestHandled,
}: {
  organizations: Organization[];
  request?: NavigateSearchDetail | null;
  onRequestHandled?: () => void;
}) {
  const activeOrganizationId = useActiveOrganizationId();
  const [selectedOrgId, setSelectedOrgId] = useState("");
  const organizationId = organizations.some((org) => org.id === selectedOrgId)
    ? selectedOrgId
    : activeOrganizationId || organizations[0]?.id || "";
  const [draftQuery, setDraftQuery] = useState("");
  const [debouncedDraft, setDebouncedDraft] = useState("");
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
  const suppressHistoryOnFocusRef = useRef(false);

  const closeHistoryAndFocusInput = useCallback(() => {
    suppressHistoryOnFocusRef.current = true;
    inputRef.current?.focus();
    suppressHistoryOnFocusRef.current = false;
    setHistoryOpen(false);
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (draftQuery.trim() === "") {
      setDebouncedDraft("");
      return;
    }
    const timer = window.setTimeout(() => setDebouncedDraft(draftQuery), 120);
    return () => window.clearTimeout(timer);
  }, [draftQuery]);

  const {
    projects,
    counts,
    visibleItems,
    warnings,
    singleError,
    isFetching,
    hasSearched,
    retryActive,
  } = useCrossSearch({
    organizationId,
    organizations,
    scope,
    debouncedDraft,
    submittedQuery,
    submittedFilters,
  });

  const selectedItem =
    visibleItems.find((item) => item.key === selectedKey) ?? visibleItems[0] ?? null;

  const submitSearch = useCallback(
    (
      rawText: string,
      nextScope: SearchScope = scope,
      nextFilters: SearchFilters = filters,
      nextOrganizationId: string = organizationId,
    ) => {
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
      setDebouncedDraft(trimmed);
      setSubmittedQuery(trimmed);
      setSubmittedFilters(nextFilters);
      setHistoryOpen(false);
      if (canRunSearch(trimmed, nextFilters)) {
        setHistory((current) =>
          recordSearchHistory(current, {
            query: trimmed,
            scope: nextScope,
            organizationId: nextOrganizationId,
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

  useEffect(() => {
    if (!request || !activeOrganizationId) return;
    // The palette searches the active connection, whichever one was picked here.
    setSelectedOrgId(activeOrganizationId);
    setDraftQuery(request.query);
    setSelectedKey(null);
    setScope(request.scope);
    const nextFilters: SearchFilters = {
      ...DEFAULT_SEARCH_FILTERS,
      prStatuses: PR_STATUS_OPTIONS.map((option) => option.id),
    };
    setFilters(nextFilters);
    submitSearch(request.query, request.scope, nextFilters, activeOrganizationId);
    closeHistoryAndFocusInput();
    onRequestHandled?.();
  }, [request, activeOrganizationId]); // eslint-disable-line react-hooks/exhaustive-deps

  function applyHistory(entry: SearchHistoryEntry) {
    setDraftQuery(entry.query);
    setSelectedKey(null);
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
    submitSearch(entry.query, entry.scope, nextFilters, entry.organizationId);
    closeHistoryAndFocusInput();
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      <form
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setHistoryOpen(false);
        }}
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
            onFocus={() => {
              if (suppressHistoryOnFocusRef.current) {
                suppressHistoryOnFocusRef.current = false;
                return;
              }
              setHistoryOpen(history.length > 0 && draftQuery.trim() === "");
            }}
            onChange={(event) => {
              const next = event.target.value;
              setDraftQuery(next);
              if (next.trim() === "") setSubmittedQuery("");
              // Other text is another search: start on its first result.
              setSelectedKey(null);
              if (next.trim() !== "") setHistoryOpen(false);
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
                event.stopPropagation();
                items[(idx + 1) % items.length]?.focus();
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                event.stopPropagation();
                if (idx <= 0) inputRef.current?.focus();
                else items[idx - 1]?.focus();
              } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                closeHistoryAndFocusInput();
              } else if (event.key === "Enter" || event.key === " ") {
                event.stopPropagation();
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
        onOrganizationChange={(id) => {
          if (id === organizationId) return;
          setSelectedOrgId(id);
          setFilters((current) =>
            current.projectName ? { ...current, projectName: "" } : current,
          );
          setSubmittedFilters((current) =>
            current.projectName ? { ...current, projectName: "" } : current,
          );
        }}
        projects={projects}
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

      <div className="flex min-h-0 flex-1 gap-1.5 overflow-hidden p-1.5">
        <SearchResultsList
          items={visibleItems}
          searchKey={JSON.stringify([organizationId, scope, debouncedDraft || submittedQuery, submittedFilters])}
          selectedKey={selectedItem?.key ?? null}
          onSelect={setSelectedKey}
          onOpen={openItem}
          onOpenExternal={openExternal}
          onCopyUrl={copyUrl}
          isFetching={isFetching}
          hasSearched={hasSearched}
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
