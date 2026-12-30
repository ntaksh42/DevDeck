import type { RefObject } from "react";
import { DockFilterBar, DockFilterInput, type useDockFilter } from "@/components/DockFilterBar";
import { ListStateChip } from "@/components/ListStatusBar";
import type { Organization } from "@/lib/azdoCommands";
import { InboxGroupFilter } from "./InboxGroupFilter";
import type { InboxGroupBy } from "./inboxGrouping";
import type { InboxGroup, InboxTab } from "./inboxPresentation";

/** The Inbox list's controls in the dock tab strip: comment groups, then the filters. */
export function InboxListHeader({
  group,
  groupCounts,
  onGroupChange,
  onFocusList,
  tab,
  onLeaveTab,
  organizations,
  organizationId,
  onOrganizationChange,
  filterText,
  onFilterTextChange,
  filterBar,
  filterInputRef,
  groupBy,
  onGroupByChange,
  onClearColumnFilters,
}: {
  group: InboxGroup;
  groupCounts: Record<InboxGroup, number>;
  onGroupChange: (group: InboxGroup) => void;
  onFocusList: () => void;
  tab: InboxTab;
  /** Returns the list to the open items. */
  onLeaveTab: () => void;
  organizations: Organization[];
  organizationId: string;
  onOrganizationChange: (id: string) => void;
  filterText: string;
  onFilterTextChange: (value: string) => void;
  filterBar: ReturnType<typeof useDockFilter>;
  filterInputRef: RefObject<HTMLInputElement | null>;
  groupBy: InboxGroupBy;
  onGroupByChange: (groupBy: InboxGroupBy) => void;
  /** Set while a column filter hides rows. */
  onClearColumnFilters?: () => void;
}) {
  return (
    <div data-strip-shrinks={filterBar.open || undefined} className="flex min-w-0 items-center gap-2">
      {/* In a narrow strip this gives its room to the open filter. */}
      <div className="flex min-w-0 overflow-hidden">
        <InboxGroupFilter value={group} counts={groupCounts} onChange={onGroupChange} onFocusList={onFocusList} />
      </div>
      {tab !== "open" ? (
        <ListStateChip label={tab === "done" ? "Done" : "Snoozed"} onClear={onLeaveTab} />
      ) : null}
      {organizations.length > 1 ? (
        <select
          value={organizationId}
          onChange={(event) => onOrganizationChange(event.target.value)}
          aria-label="Filter by organization"
          className="h-5 rounded border border-input bg-field px-1 text-2xs outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="">All organizations</option>
          {organizations.map((org) => (
            <option key={org.id} value={org.id}>
              {org.name}
            </option>
          ))}
        </select>
      ) : null}
      <DockFilterBar
        label="Filter inbox"
        open={filterBar.open}
        onOpen={filterBar.onOpen}
        onClose={filterBar.onClose}
        inputRef={filterInputRef}
        hasValue={filterText.trim().length > 0}
        chips={[
          ...(filterText.trim() ? [{ label: filterText.trim(), onClear: () => onFilterTextChange("") }] : []),
          ...(onClearColumnFilters ? [{ label: "Column filters", onClear: onClearColumnFilters }] : []),
        ]}
      >
        <DockFilterInput
          inputRef={filterInputRef}
          value={filterText}
          onChange={onFilterTextChange}
          placeholder="Filter by title, author, repo…"
          ariaLabel="Filter inbox items"
        />
      </DockFilterBar>
      <label title="Group rows by (B)" className="flex shrink-0 items-center gap-1 pr-0.5 text-2xs text-muted-foreground">
        Group
        <select
          aria-label="Group inbox items by"
          value={groupBy}
          onChange={(event) => onGroupByChange(event.target.value as InboxGroupBy)}
          className="h-5 rounded border border-input bg-field px-1 text-2xs text-foreground outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="kind">Kind</option>
          <option value="none">None</option>
        </select>
      </label>
    </div>
  );
}
