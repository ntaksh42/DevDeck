import { useCallback, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import { ErrorState, LoadingState } from "@/components/StateDisplay";
import { itemCount, ListStatusBar } from "@/components/ListStatusBar";
import { activeColumnFilterCount } from "@/lib/columnFilters";
import { useElementWidth } from "@/lib/useElementWidth";
import { useLatestRef } from "@/lib/useLatestRef";
import { useMinuteTick } from "@/lib/useMinuteTick";
import { isEditableTarget } from "@/lib/utils";
import type { useInboxListFocus } from "./useInboxListFocus";
import type { InboxRowHandlers } from "./InboxRow";
import { InboxRows } from "./InboxRows";
import { InboxGridHeader, type InboxGridHeaderProps } from "./InboxGridHeader";
import { inboxLayout } from "./inboxColumns";
import type { InboxDisplayRow, InboxGroupBy, InboxSectionKey } from "./inboxGrouping";
import { useInboxScanLimit } from "./useInboxScanLimit";
import type { InboxEntry, InboxGroup, InboxTab } from "./inboxPresentation";
import type { InboxUndo } from "./useInboxStateChanges";

const EMPTY_MESSAGE: Record<InboxTab, string> = {
  open: "Nothing needs your response.",
  snoozed: "No snoozed items.",
  done: "No finished items yet.",
};

/**
 * The left pane: column header, virtualized one-line rows and the status bar. The Done / Snoozed buttons there switch the list to that state; the
 * filter and the state chip live in the dock tab band (see `InboxListHeader`).
 */
export function InboxListPane({
  tab,
  group,
  tabCounts,
  onTabChange,
  filterText,
  header,
  listRef,
  focusHandlers,
  onFocusList,
  rowRefs,
  scroller,
  onScroller,
  entries,
  displayRows,
  groupBy,
  collapsed,
  onToggleSection,
  selectedIndex,
  checkedIds,
  isLoading,
  error,
  onRetry,
  onSelect,
  onOpen,
  onKeyDown,
  undo,
  onUndo,
}: {
  tab: InboxTab;
  group: InboxGroup;
  tabCounts: Record<InboxTab, number>;
  onTabChange: (tab: InboxTab) => void;
  filterText: string;
  header: InboxGridHeaderProps;
  listRef: RefObject<HTMLDivElement | null>;
  focusHandlers: ReturnType<typeof useInboxListFocus>;
  onFocusList: () => void;
  rowRefs: RefObject<(HTMLDivElement | null)[]>;
  scroller: HTMLDivElement | null;
  onScroller: (element: HTMLDivElement | null) => void;
  entries: InboxEntry[];
  displayRows: InboxDisplayRow[];
  groupBy: InboxGroupBy;
  collapsed: ReadonlySet<InboxSectionKey>;
  onToggleSection: (key: InboxSectionKey) => void;
  selectedIndex: number;
  checkedIds: ReadonlySet<number>;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelect: (index: number) => void;
  /** Double click: the item itself, in DevDeck. */
  onOpen: (entry: InboxEntry) => void;
  onKeyDown: (event: KeyboardEvent) => void;
  undo: InboxUndo | null;
  onUndo: () => void;
}) {
  const minuteTick = useMinuteTick();
  const scanLimit = useInboxScanLimit();
  const selected = entries[selectedIndex];
  // Stable, so that moving the selection renders two rows only.
  const latest = useLatestRef({ onSelect, onOpen });
  const rowHandlers: InboxRowHandlers = {
    rowRefs,
    onSelect: useCallback((index: number) => latest.current.onSelect(index), [latest]),
    onOpen: useCallback((entry: InboxEntry) => latest.current.onOpen(entry), [latest]),
  };
  // The scroller's content box: what the rows get beside the scrollbar.
  const width = useElementWidth(scroller);
  const layout = inboxLayout(width);

  // Escape from the Done / Snoozed list (rows or status bar) returns to the open list.
  function handleSectionKeyDown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented || tab === "open" || isEditableTarget(event.target)) return;
    event.preventDefault();
    onTabChange("open");
    window.setTimeout(() => listRef.current?.focus(), 0);
  }

  return (
    <section
      aria-label="Inbox"
      onKeyDown={handleSectionKeyDown}
      style={{ "--inbox-when": tab === "snoozed" ? "6.25rem" : "3rem" } as CSSProperties}
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-card"
    >
      {error ? (
        <ErrorState message={error} onRetry={onRetry} />
      ) : (
        <>
          <InboxGridHeader layout={layout} width={width} {...header} />
          <div
            ref={listRef}
            role="listbox"
            aria-label="Inbox items"
            aria-busy={isLoading}
            aria-activedescendant={selected ? `inbox-row-${selected.id}` : undefined}
            data-primary-grid="true"
            tabIndex={entries.length > 0 ? -1 : 0}
            onKeyDown={onKeyDown}
            onFocusCapture={focusHandlers.onFocusCapture}
            onBlurCapture={focusHandlers.onBlurCapture}
            onFocus={(event) => {
              if (event.target === event.currentTarget) onFocusList();
            }}
            className="flex min-h-0 flex-1 flex-col outline-none"
          >
            {isLoading ? (
              <LoadingState />
            ) : displayRows.length === 0 ? (
              <div className="px-3 py-6 text-center text-sm text-muted-foreground">
                {filterText.trim() || group !== "all" || activeColumnFilterCount(header.columnFilters) > 0 ? "No items match the filter." : EMPTY_MESSAGE[tab]}
              </div>
            ) : (
              <div ref={onScroller} className="min-h-0 flex-1 overflow-y-auto [overflow-anchor:none]">
                <InboxRows
                  scroller={scroller}
                  displayRows={displayRows}
                  collapsed={collapsed}
                  onToggleSection={onToggleSection}
                  tab={tab}
                  list={`inbox:${tab}:${group}`}
                  viewKey={`${tab}:${groupBy}:${header.sort.key}:${header.sort.direction}`}
                  layout={layout}
                  selectedIndex={selectedIndex}
                  checkedIds={checkedIds}
                  minuteTick={minuteTick}
                  {...rowHandlers}
                />
              </div>
            )}
          </div>
        </>
      )}

      <ListStatusBar
        summary={[
          itemCount(entries.length),
          checkedIds.size > 0 && `${checkedIds.size} marked (Esc clears)`,
          scanLimit && (
            <span key="scan" title={scanLimit} className="text-amber-600 dark:text-amber-400">
              Scan limited — some comments may be missing
            </span>
          ),
        ]}
        done={{ count: tabCounts.done, active: tab === "done", onToggle: () => onTabChange(tab === "done" ? "open" : "done") }}
        snoozed={{
          count: tabCounts.snoozed,
          active: tab === "snoozed",
          onToggle: () => onTabChange(tab === "snoozed" ? "open" : "snoozed"),
        }}
        helpSection="inbox"
      >
        {undo ? (
          <span role="status" className="flex shrink-0 items-center gap-1.5">
            <span>{undo.label}</span>
            <button
              type="button"
              onClick={onUndo}
              title="Undo (U)"
              className="rounded border border-border bg-card px-2 py-0.5 text-xs hover:bg-secondary focus:outline-none focus:ring-1 focus:ring-ring"
            >
              Undo <kbd className="font-mono text-3xs">U</kbd>
            </button>
          </span>
        ) : null}
      </ListStatusBar>
    </section>
  );
}
