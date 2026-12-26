import type { ComponentProps, RefObject } from "react";
import { DockFilterBar, DockFilterInput, type useDockFilter } from "@/components/DockFilterBar";
import { ListStateChip } from "@/components/ListStatusBar";
import type { Organization } from "@/lib/azdoCommands";
import { InboxColumnFilterBar } from "./InboxColumnFilterBar";
import { InboxGroupFilter } from "./InboxGroupFilter";
import type { InboxGroup, InboxTab } from "./inboxPresentation";

/**
 * The Inbox list's band: comment groups at the start, filters at the end.
 * `data-dock-band` makes it take the whole tab strip (see index.css): the only
 * panel needs no tab of its own.
 */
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
  columnFilters,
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
  columnFilters: ComponentProps<typeof InboxColumnFilterBar>;
}) {
  return (
    <div data-dock-band="true" className="flex h-full min-w-0 flex-1 items-center gap-2 pl-2">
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
      <InboxColumnFilterBar {...columnFilters} />
      <DockFilterBar
        label="Filter inbox"
        open={filterBar.open}
        onOpen={filterBar.onOpen}
        onClose={filterBar.onClose}
        inputRef={filterInputRef}
        hasValue={filterText.trim().length > 0}
        chips={
          filterText.trim()
            ? [{ label: filterText.trim(), onClear: () => onFilterTextChange("") }]
            : []
        }
      >
        <DockFilterInput
          inputRef={filterInputRef}
          value={filterText}
          onChange={onFilterTextChange}
          placeholder="Filter by title, author, repo…"
          ariaLabel="Filter inbox items"
        />
      </DockFilterBar>
      {/* Last in the DOM so Shift+Tab from the list reaches it first. */}
      <div className="order-first mr-auto shrink-0">
        <InboxGroupFilter value={group} counts={groupCounts} onChange={onGroupChange} onFocusList={onFocusList} />
      </div>
    </div>
  );
}
