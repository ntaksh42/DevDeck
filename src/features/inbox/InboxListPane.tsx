import { useCallback, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { ErrorState, LoadingState } from "@/components/StateDisplay";
import { itemCount, ListStatusBar } from "@/components/ListStatusBar";
import { activeColumnFilterCount } from "@/lib/columnFilters";
import { useLatestRef } from "@/lib/useLatestRef";
import { useMinuteTick } from "@/lib/useMinuteTick";
import { isEditableTarget } from "@/lib/utils";
import { InboxColumnFilterBar } from "./InboxColumnFilterBar";
import type { InboxFilterColumn } from "./inboxColumnFilters";
import type { useInboxListFocus } from "./useInboxListFocus";
import type { InboxRowHandlers } from "./InboxRow";
import { InboxRows } from "./InboxRows";
import { InboxOpenRow, useInboxOpenRow } from "./InboxOpenRow";
import type { InboxScroll } from "./inboxScroll";
import { useInboxScanLimit } from "./useInboxScanLimit";
import type { InboxEntry, InboxGroup, InboxTab } from "./inboxPresentation";
import type { InboxUndo } from "./useInboxStateChanges";

const EMPTY_MESSAGE: Record<InboxTab, string> = {
  open: "Nothing needs your response.",
  snoozed: "No snoozed items.",
  done: "No finished items yet.",
};

/**
 * The list, with the selected row's details opened in place, and its status
 * bar. The Done / Snoozed buttons there switch the list to that state; the
 * filter and the state chip live in the dock tab band (see `InboxListHeader`).
 */
export function InboxListPane({
  tab,
  group,
  tabCounts,
  onTabChange,
  filterText,
  columnFilters,
  onOpenColumnFilter,
  onClearColumnFilters,
  listRef,
  sectionRef,
  focusHandlers,
  onFocusList,
  rowRefs,
  scroll,
  entries,
  selectedIndex,
  open,
  detail,
  detailLoading,
  checkedIds,
  isLoading,
  error,
  onRetry,
  onSelect,
  onToggle,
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
  columnFilters: Partial<Record<InboxFilterColumn, Set<string>>>;
  onOpenColumnFilter: (column: InboxFilterColumn, anchorEl: HTMLButtonElement) => void;
  onClearColumnFilters: () => void;
  listRef: RefObject<HTMLDivElement | null>;
  sectionRef: RefObject<HTMLElement | null>;
  focusHandlers: ReturnType<typeof useInboxListFocus>;
  onFocusList: () => void;
  rowRefs: RefObject<(HTMLDivElement | null)[]>;
  scroll: InboxScroll;
  entries: InboxEntry[];
  selectedIndex: number;
  /** Whether the selected row shows its details. */
  open: boolean;
  /** The selected item's details; null when it has not been opened. */
  detail: ReactNode;
  detailLoading: boolean;
  checkedIds: ReadonlySet<number>;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelect: (index: number) => void;
  onToggle: (index: number) => void;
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
  const latest = useLatestRef({ onSelect, onToggle });
  const selectRow = useCallback((index: number) => latest.current.onSelect(index), [latest]);
  const toggleRow = useCallback((index: number) => latest.current.onToggle(index), [latest]);
  const rowHandlers: InboxRowHandlers = { rowRefs, onSelect: selectRow, onToggle: toggleRow };

  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const scrollerRef = useCallback((element: HTMLDivElement | null) => {
    scroll.setScroller(element);
    setScroller(element);
  }, [scroll]);
  const shown = !isLoading && !!selected;
  const { detailRef, height } = useInboxOpenRow({
    scroll,
    index: selectedIndex,
    itemId: shown ? selected.id : null,
    open: shown && open,
  });

  // The first click of a double click opens the row and can move others under
  // the pointer; the second must not press what is there now.
  const clickedRow = useRef<InboxEntry | null>(null);
  function handleClickCapture(event: MouseEvent) {
    if (event.detail > 1) {
      if (clickedRow.current) event.stopPropagation();
      return;
    }
    const row = (event.target as HTMLElement).closest('[role="option"]');
    clickedRow.current = row ? (entries.find((entry) => `inbox-row-${entry.id}` === row.id) ?? null) : null;
  }

  // Escape from the Done / Snoozed list (rows or status bar) returns to the open list.
  function handleSectionKeyDown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented || tab === "open" || isEditableTarget(event.target)) return;
    event.preventDefault();
    onTabChange("open");
    window.setTimeout(() => listRef.current?.focus(), 0);
  }

  return (
    <section
      ref={sectionRef}
      aria-label="Inbox"
      onKeyDown={handleSectionKeyDown}
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-card"
    >
      <InboxColumnFilterBar
        columnFilters={columnFilters}
        onOpenFilter={onOpenColumnFilter}
        onClear={onClearColumnFilters}
      />
      {error ? (
        <ErrorState message={error} onRetry={onRetry} />
      ) : (
        <div
          ref={scrollerRef}
          onWheel={scroll.stopFollowing}
          onPointerDown={scroll.stopFollowing}
          onClickCapture={handleClickCapture}
          onDoubleClick={() => clickedRow.current && onOpen(clickedRow.current)}
          className="relative min-h-0 flex-1 overflow-y-auto [overflow-anchor:none] [scrollbar-gutter:stable]"
        >
          <div
            ref={listRef}
            role="listbox"
            aria-label="Inbox items"
            aria-busy={isLoading}
            aria-activedescendant={selected ? `inbox-row-${selected.id}` : undefined}
            data-primary-grid="true"
            // Left / Right close and enter the open row here instead of changing panes.
            data-pane-arrow-keys="local"
            tabIndex={entries.length > 0 ? -1 : 0}
            onKeyDown={onKeyDown}
            onFocusCapture={focusHandlers.onFocusCapture}
            onBlurCapture={focusHandlers.onBlurCapture}
            onFocus={(event) => {
              if (event.target === event.currentTarget) onFocusList();
            }}
            className="outline-none [container-type:inline-size]"
          >
            {isLoading ? (
              <LoadingState />
            ) : entries.length === 0 ? (
              <div className="px-3 py-6 text-center text-sm text-muted-foreground">
                {filterText.trim() || group !== "all" || activeColumnFilterCount(columnFilters) > 0 ? "No items match the filter." : EMPTY_MESSAGE[tab]}
              </div>
            ) : (
              <InboxRows
                scroller={scroller}
                entries={entries}
                tab={tab}
                selectedIndex={selectedIndex}
                detailHeight={height}
                checkedIds={checkedIds}
                minuteTick={minuteTick}
                {...rowHandlers}
              />
            )}
          </div>
          {shown && detail ? (
            <InboxOpenRow detailRef={detailRef} index={selectedIndex} open={open} height={height} loading={detailLoading}>
              {detail}
            </InboxOpenRow>
          ) : null}
        </div>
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
