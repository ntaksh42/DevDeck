import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { HeaderToolbarPortal } from '@/components/HeaderToolbarSlot';
import { useMutation, useQuery } from "@tanstack/react-query";
import { Info, Loader2, Search, SlidersHorizontal, X } from "lucide-react";
import {
  searchWorkItems,
  type WorkItemSummary,
  listWorkItemProjects,
  commandErrorMessage,
} from "@/lib/azdoCommands";
import { useActiveOrganizationId } from "@/lib/useActiveConnection";
import { matchesWorkItemQuery, parseSearchQuery } from "@/lib/searchQuery";
import { handleSearchInputEscape } from "@/lib/utils";
import { ErrorState } from "@/components/StateDisplay";
import { WiSearchFiltersPopover } from "./WiSearchFiltersPopover";
import { WorkItemsGrid } from "./WorkItemsGrid";
import { WorkItemFilterBar } from "./WorkItemFilterBar";
import { toMatchTarget } from "./workItemMatchTarget";
import { workItemQueryKeys } from "./queryKeys";
import { WiSearchHistory, summarizeWiSearchFilters, type WiSearchFilters } from "./WiSearchHistory";
import { useSearchHistory } from "@/lib/searchHistory";

const WORK_ITEM_STATE_OPTIONS = [
  "New",
  "To Do",
  "Active",
  "Doing",
  "Committed",
  "In Progress",
  "Resolved",
  "Done",
  "Closed",
  "Removed",
].map((value) => ({ value, label: value }));
const WORK_ITEM_TYPE_OPTIONS = [
  "Bug",
  "Epic",
  "Feature",
  "Issue",
  "Impediment",
  "Product Backlog Item",
  "Task",
  "Test Case",
  "User Story",
].map((value) => ({ value, label: value }));

export function WorkItemSearch({
  externalSearch,
  onExternalSearchHandled,
}: {
  externalSearch?: { query: string; requestId: number; organizationId?: string; workItem?: WorkItemSummary } | null;
  onExternalSearchHandled?: () => void;
}) {
  const organizationId = useActiveOrganizationId();
  // The query only affects results on submit. Keep keystrokes local to the input.
  const inputRef = useRef<HTMLInputElement>(null);
  const query = useRef("");
  function setQuery(text: string) {
    query.current = text;
    if (inputRef.current) inputRef.current.value = text;
  }
  const [states, setStates] = useState<string[]>([]);
  const [workItemTypes, setWorkItemTypes] = useState<string[]>([]);
  const [projectIds, setProjectIds] = useState<string[]>([]);
  const [filterAnchor, setFilterAnchor] = useState<DOMRect | null>(null);
  const filterButtonRef = useRef<HTMLButtonElement | null>(null);

  const projectsQuery = useQuery({
    queryKey: workItemQueryKeys.searchProjects(organizationId),
    queryFn: () => listWorkItemProjects({ organizationId }),
    enabled: !!organizationId,
    staleTime: 5 * 60_000,
  });
  const projects = projectsQuery.data ?? [];

  const [resultFilter, setResultFilter] = useState("");

  const mutation = useMutation({ mutationFn: searchWorkItems });
  const searchHistory = useSearchHistory<WiSearchFilters>("workItemSearch");
  const [openedItem, setOpenedItem] = useState<WorkItemSummary | null>(null);
  const results = useMemo(() => openedItem ? [openedItem] : mutation.data ?? [], [openedItem, mutation.data]);
  // Client-side smart filtering over the server results, matching My Work Items
  // (#1234, p:1, @user, s:active, t:bug). Empty filter keeps every row.
  const filteredResults = useMemo(() => {
    const parsed = parseSearchQuery(resultFilter);
    if (parsed.filters.length === 0 && parsed.text.length === 0) return results;
    return results.filter((item) => matchesWorkItemQuery(toMatchTarget(item), parsed));
  }, [results, resultFilter]);

  useEffect(() => {
    if (!externalSearch) return;
    const targetOrganizationId = organizationId;
    setQuery(externalSearch.query);
    setStates([]);
    setWorkItemTypes([]);
    setProjectIds([]);
    setResultFilter("");
    setOpenedItem(externalSearch.workItem ?? null);
    mutation.reset();
    if (!externalSearch.workItem) mutation.mutate({
      organizationId: targetOrganizationId,
      query: externalSearch.query,
      states: undefined,
      workItemTypes: undefined,
      projectIds: undefined,
    });
    onExternalSearchHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalSearch?.requestId]);

  // Runs a search; `record: false` is for opening a recently viewed item, which
  // is a lookup by id rather than a search worth remembering.
  function runSearch(text: string, filters: WiSearchFilters, record = true) {
    setOpenedItem(null);
    mutation.mutate({
      organizationId,
      query: text,
      states: filters.states.length > 0 ? filters.states : undefined,
      workItemTypes: filters.workItemTypes.length > 0 ? filters.workItemTypes : undefined,
      projectIds: filters.projectIds.length > 0 ? filters.projectIds : undefined,
    });
    if (record) {
      searchHistory.record({ organizationId, query: text, filters, summary: summarizeWiSearchFilters(filters) });
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    runSearch(query.current, { states, workItemTypes, projectIds });
  }

  function applyAndRun(text: string, filters: WiSearchFilters, record = true) {
    setQuery(text);
    setStates(filters.states);
    setWorkItemTypes(filters.workItemTypes);
    setProjectIds(filters.projectIds);
    runSearch(text, filters, record);
  }

  const activeFilterCount = projectIds.length + states.length + workItemTypes.length;
  const projectOptions = useMemo(
    () => projects.map((p) => ({ value: p.projectId, label: p.projectName })),
    [projects],
  );
  function closeFilters() {
    setFilterAnchor(null);
    window.setTimeout(() => filterButtonRef.current?.focus(), 0);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* The search row lives in the header next to the breadcrumb. */}
      <HeaderToolbarPortal>
        <form className="flex min-w-0 flex-1 items-center gap-2" onSubmit={onSubmit}>
          <div className="flex h-7 min-w-[180px] flex-1 items-center rounded-md border border-input bg-field px-2 focus-within:ring-2 focus-within:ring-ring">
            <Search className="mr-1.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              ref={inputRef}
              defaultValue={query.current}
              onChange={(event) => { query.current = event.target.value; }}
              onKeyDown={handleSearchInputEscape}
              placeholder="Search work items…"
              aria-label="Search"
              autoFocus
              className="min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
          </div>
          {activeFilterCount > 0 ? (
            <span className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 text-xs font-medium text-link">
              {[
                projectIds.length ? `${projectIds.length} project${projectIds.length > 1 ? "s" : ""}` : null,
                states.length ? `${states.length} state${states.length > 1 ? "s" : ""}` : null,
                workItemTypes.length ? `${workItemTypes.length} type${workItemTypes.length > 1 ? "s" : ""}` : null,
              ].filter(Boolean).join(" · ")}
              <button
                type="button"
                aria-label="Clear search filters"
                onClick={() => applyAndRun(query.current, { projectIds: [], states: [], workItemTypes: [] })}
                className="rounded p-0.5 hover:bg-primary/20"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </span>
          ) : null}
          <button
            ref={filterButtonRef}
            type="button"
            data-wi-filters-trigger="true"
            aria-expanded={!!filterAnchor}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              setFilterAnchor((cur) => (cur ? null : rect));
            }}
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-input bg-card px-2.5 text-sm text-foreground hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
          </button>
          <button
            type="submit"
            disabled={mutation.isPending || !organizationId}
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {mutation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Search
          </button>
          <span
            className="shrink-0 text-muted-foreground"
            title={openedItem ? "Opened from live Azure DevOps search. Use Ctrl+K to search all accessible projects." : "Showing locally synced data — refreshed automatically every 5 minutes."}
            aria-label={openedItem ? "Opened from live Azure DevOps search" : "Showing locally synced data — refreshed automatically every 5 minutes."}
            role="note"
          >
            <Info className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </form>
      </HeaderToolbarPortal>
      {filterAnchor ? (
        <WiSearchFiltersPopover
          anchor={filterAnchor}
          projects={projectOptions}
          projectsLoading={projectsQuery.isLoading}
          stateOptions={WORK_ITEM_STATE_OPTIONS}
          typeOptions={WORK_ITEM_TYPE_OPTIONS}
          projectIds={projectIds}
          states={states}
          workItemTypes={workItemTypes}
          onProjectIdsChange={setProjectIds}
          onStatesChange={setStates}
          onWorkItemTypesChange={setWorkItemTypes}
          onApply={() => runSearch(query.current, { projectIds, states, workItemTypes })}
          onReset={() => {
            setProjectIds([]);
            setStates([]);
            setWorkItemTypes([]);
          }}
          onClose={closeFilters}
        />
      ) : null}

      {mutation.isError ? (
        <ErrorState message={commandErrorMessage(mutation.error)} />
      ) : null}

      <WorkItemsGrid
        filterResetKey={externalSearch?.requestId}
        dataUpdatedAt={mutation.submittedAt || undefined}
        isFetching={mutation.isPending && results.length > 0}
        loading={mutation.isPending && results.length === 0}
        results={filteredResults}
        searched={openedItem !== null || mutation.isSuccess}
        emptyContent={
          <WiSearchHistory
            organizationId={organizationId}
            history={searchHistory}
            onRun={applyAndRun}
            // Searching by id shows the item selected in the preview.
            onOpenItem={(item) => applyAndRun(String(item.id), { states: [], workItemTypes: [], projectIds: [] }, false)}
          />
        }
        filterBar={
          mutation.isSuccess ? (
            <WorkItemFilterBar value={resultFilter} onChange={setResultFilter} ariaLabel="Filter results" label="Filter results" />
          ) : undefined
        }
        snoozeOrganizationId={organizationId}
        agentList={{ id: 'work-item-search', title: 'Work item search results', notes: [resultFilter.trim() && `Result filter: ${resultFilter.trim()}`] }}
      />
    </div>
  );
}
