import { SlidersHorizontal, X } from "lucide-react";
import type { Organization, WorkItemProjectOption } from "@/lib/azdoCommands";
import { SEGMENT_GROUP, segmentClass } from "@/components/segmentedFilter";
import {
  activeFilterCount,
  PR_STATUS_OPTIONS,
  SEARCH_SCOPES,
  type PrStatusFilter,
  type SearchFilters,
  type SearchScope,
} from "./searchTypes";

const WI_STATE_SUGGESTIONS = ["New", "Active", "Resolved", "Closed", "Done", "Removed"];

export function SearchFiltersBar({
  scope,
  onScopeChange,
  counts,
  organizations,
  organizationId,
  onOrganizationChange,
  projects,
  filters,
  onFiltersChange,
  filtersOpen,
  onToggleFilters,
  onApplyFilters,
  onResetFilters,
}: {
  scope: SearchScope;
  onScopeChange: (scope: SearchScope) => void;
  counts: Record<SearchScope, number>;
  organizations: Organization[];
  organizationId: string;
  onOrganizationChange: (id: string) => void;
  projects: WorkItemProjectOption[];
  filters: SearchFilters;
  onFiltersChange: (next: SearchFilters) => void;
  filtersOpen: boolean;
  onToggleFilters: () => void;
  onApplyFilters: () => void;
  onResetFilters: () => void;
}) {
  const filterCount = activeFilterCount(filters);
  const isWikiOrCode = scope === "wiki" || scope === "code";
  const unsupportedFilterInputClass = "disabled:cursor-not-allowed disabled:opacity-50";

  function onScopeKeyDown(event: React.KeyboardEvent, index: number) {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const delta = event.key === "ArrowRight" ? 1 : -1;
      const next = (index + delta + SEARCH_SCOPES.length) % SEARCH_SCOPES.length;
      const target = SEARCH_SCOPES[next]!;
      onScopeChange(target.id);
      const container = event.currentTarget.parentElement;
      const buttons = container?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
      buttons?.[next]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      onScopeChange(SEARCH_SCOPES[0]!.id);
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')?.[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      const last = SEARCH_SCOPES.length - 1;
      onScopeChange(SEARCH_SCOPES[last]!.id);
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')?.[last]?.focus();
    }
  }

  function togglePrStatus(status: PrStatusFilter) {
    const exists = filters.prStatuses.includes(status);
    const next = exists
      ? filters.prStatuses.filter((item) => item !== status)
      : [...filters.prStatuses, status];
    if (next.length === 0) return;
    onFiltersChange({ ...filters, prStatuses: next });
  }

  return (
    <div className="space-y-2 border-b border-border bg-card px-4 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Search scope" className={SEGMENT_GROUP}>
          {SEARCH_SCOPES.map((item, index) => {
            const active = scope === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onClick={() => onScopeChange(item.id)}
                onKeyDown={(event) => onScopeKeyDown(event, index)}
                className={segmentClass(active, "md")}
              >
                <span>{item.label}</span>
                {counts[item.id] > 0 ? (
                  <span className="rounded bg-muted px-1 text-3xs tabular-nums text-foreground">
                    {counts[item.id]}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {organizations.length > 1 ? (
            <label className="flex items-center gap-1 text-xs text-muted-foreground">
              <span className="sr-only">Organization</span>
              <select
                aria-label="Organization"
                value={organizationId}
                onChange={(event) => onOrganizationChange(event.target.value)}
                className="h-7 rounded-md border border-input bg-field px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
              >
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.displayName?.trim() || org.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <label className="flex items-center gap-1 text-xs text-muted-foreground">
            <span className="sr-only">Project</span>
            <select
              aria-label="Project"
              value={filters.projectName}
              onChange={(event) =>
                onFiltersChange({ ...filters, projectName: event.target.value })
              }
              className="h-7 max-w-[12rem] rounded-md border border-input bg-field px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">All projects</option>
              {projects.map((project) => (
                <option key={project.projectId} value={project.projectName}>
                  {project.projectName}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            aria-expanded={filtersOpen}
            onClick={onToggleFilters}
            className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium outline-none focus:ring-2 focus:ring-ring ${
              filtersOpen || filterCount > 0
                ? "border-primary/60 bg-primary/10 text-foreground"
                : "border-border bg-background text-muted-foreground hover:bg-secondary hover:text-foreground"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Filters</span>
            {filterCount > 0 ? (
              <span className="rounded bg-primary/20 px-1 text-3xs tabular-nums">
                {filterCount}
              </span>
            ) : null}
          </button>

          {filterCount > 0 ? (
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-xs text-muted-foreground outline-none hover:bg-secondary hover:text-foreground focus:ring-2 focus:ring-ring"
            >
              <X className="h-3 w-3" aria-hidden="true" />
              Reset
            </button>
          ) : null}
        </div>
      </div>

      {filtersOpen ? (
        <div
          aria-label="Search filters"
          className="flex flex-wrap items-end gap-3 rounded-md border border-border bg-background px-3 py-2 text-xs"
        >
          <fieldset disabled={isWikiOrCode} className={`flex items-center gap-2 ${isWikiOrCode ? "opacity-50" : ""}`}>
            <legend className="mb-1 text-3xs font-medium uppercase tracking-wide text-muted-foreground">
              PR status
            </legend>
            {PR_STATUS_OPTIONS.map((option) => (
              <label key={option.id} className={`flex items-center gap-1 text-xs ${isWikiOrCode ? "cursor-not-allowed" : ""}`}>
                <input
                  type="checkbox"
                  disabled={isWikiOrCode}
                  checked={filters.prStatuses.includes(option.id)}
                  onChange={() => togglePrStatus(option.id)}
                  className="rounded border-input disabled:cursor-not-allowed"
                />
                <span>{option.label}</span>
              </label>
            ))}
          </fieldset>

          <label className="flex flex-col gap-1">
            <span className="text-3xs font-medium uppercase tracking-wide text-muted-foreground">
              WI state
            </span>
            <input
              type="text"
              list="search-wi-states"
              disabled={isWikiOrCode}
              value={filters.wiState}
              placeholder="Any state"
              onChange={(event) => onFiltersChange({ ...filters, wiState: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  onApplyFilters();
                }
              }}
              className={`h-7 w-28 rounded-md border border-input bg-field px-2 text-xs outline-none focus:ring-2 focus:ring-ring ${unsupportedFilterInputClass}`}
            />
            <datalist id="search-wi-states">
              {WI_STATE_SUGGESTIONS.map((state) => (
                <option key={state} value={state} />
              ))}
            </datalist>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-3xs font-medium uppercase tracking-wide text-muted-foreground">
              Created by
            </span>
            <input
              type="text"
              disabled={isWikiOrCode}
              value={filters.createdBy}
              placeholder="Name contains…"
              onChange={(event) => onFiltersChange({ ...filters, createdBy: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  onApplyFilters();
                }
              }}
              className={`h-7 w-36 rounded-md border border-input bg-field px-2 text-xs outline-none focus:ring-2 focus:ring-ring ${unsupportedFilterInputClass}`}
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-3xs font-medium uppercase tracking-wide text-muted-foreground">
              Created from
            </span>
            <input
              type="date"
              disabled={isWikiOrCode}
              value={filters.fromDate}
              onChange={(event) => onFiltersChange({ ...filters, fromDate: event.target.value })}
              className={`h-7 rounded-md border border-input bg-field px-2 text-xs outline-none focus:ring-2 focus:ring-ring ${unsupportedFilterInputClass}`}
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-3xs font-medium uppercase tracking-wide text-muted-foreground">
              Created to
            </span>
            <input
              type="date"
              disabled={isWikiOrCode}
              value={filters.toDate}
              onChange={(event) => onFiltersChange({ ...filters, toDate: event.target.value })}
              className={`h-7 rounded-md border border-input bg-field px-2 text-xs outline-none focus:ring-2 focus:ring-ring ${unsupportedFilterInputClass}`}
            />
          </label>

          {filterCount > 0 ? (
            <button
              type="button"
              onClick={onResetFilters}
              className="ml-auto h-7 rounded-md border border-border px-2.5 text-xs text-muted-foreground outline-none hover:bg-secondary hover:text-foreground focus:ring-2 focus:ring-ring"
            >
              Clear filters
            </button>
          ) : null}

          {isWikiOrCode ? (
            <p className="w-full text-2xs text-muted-foreground">
              Only Project applies to {scope === "wiki" ? "Wiki" : "Code"} search.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
