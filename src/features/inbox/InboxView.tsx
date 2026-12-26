import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useInboxMeta } from "./useInboxMeta";
import {
  commandErrorMessage,
  generateActionInboxInsight,
} from "@/lib/azdoCommands";
import { threadWebUrl } from "@/features/pull-requests/PrThreadCard";
import { openExternalUrl } from "@/lib/openExternal";
import { createPrMentionSearch } from "@/features/pull-requests/prMentionSearch";
import { fetchWorkItemImageCached } from "@/lib/workItemImageCache";
import { pushToast } from "@/lib/toast";
import { clamp, isEditableTarget } from "@/lib/utils";
import { useFollowedSelection } from "@/lib/useFollowedSelection";
import { parkGridFocus } from "@/lib/parkGridFocus";
import { handlePreviewZoomKey, usePreviewZoom } from "@/lib/usePreviewZoom";
import { useDockFilter } from "@/components/DockFilterBar";
import { DockableWorkspace, type DockablePanelSpec } from "@/components/DockableWorkspace";
import type { InboxFilterColumn } from "./inboxColumnFilters";
import { usePublishAgentListScope } from "@/components/agent/agentListScope";
import { openAgentPanel, usePublishAgentSubject } from "@/components/agent/agentSubject";
import { inboxListKeyHandler } from "./inboxListKeyHandler";
import { inboxAgentList } from "./inboxAgentList";
import { InboxListHeader } from "./InboxListHeader";
import { InboxListPane } from "./InboxListPane";
import { InboxColumnFilterMenu, InboxTimeMenu } from "./InboxMenus";
import { createInboxScroll } from "./inboxScroll";
import { InboxPreview } from "./InboxPreview";
import { InboxPreviewToolbar } from "./InboxPreviewToolbar";
import type { ReplySeed } from "./InboxPreviewPanels";
import {
  agentRequestOf,
  inboxAgentSubject,
  type InboxEntry,
  type InboxLink,
  isThreadItem,
  type InboxGroup,
  type InboxTab,
} from "./inboxPresentation";
import { openInboxEntryInApp, openInboxEntryInBrowser, openInboxLink } from "./inboxNavigation";
import { useInboxDetail } from "./useInboxDetail";
import { useInboxEntries } from "./useInboxEntries";
import { useInboxListFocus } from "./useInboxListFocus";
import { useInboxChecked } from "./useInboxChecked";
import { useInboxStateChanges } from "./useInboxStateChanges";
import { useInboxReminder } from "./useInboxReminder";

/** Comment kinds Claude can write notes for (matches the backend). */
const INSIGHT_KINDS: string[] = ["pr_mention", "pr_group_mention", "pr_reply", "wi_mention", "wi_reply"];
/** Keys that scroll the details or press the focused control there. */
const LOCAL_DETAIL_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", " ", "Enter"]);
const LAYOUT_STORAGE_KEY = "azdodeck:layout:inbox:dockview:v2";

export function InboxView() {
  const [tab, setTab] = useState<InboxTab>("open");
  const [group, setGroup] = useState<InboxGroup>("all");
  const [organizationId, setOrganizationId] = useState("");
  const [filterText, setFilterText] = useState("");
  const [columnFilters, setColumnFilters] = useState<Partial<Record<InboxFilterColumn, Set<string>>>>({});
  const [openFilterCol, setOpenFilterCol] = useState<InboxFilterColumn | null>(null);
  const [filterAnchorRect, setFilterAnchorRect] = useState<DOMRect | null>(null);
  const filterButtonRef = useRef<HTMLElement | null>(null);
  // `itemOnly`: opened by the preview's button, which acts on its own item even while others are marked.
  const [timeMenu, setTimeMenu] = useState<{ kind: "snooze" | "reminder"; entryId: number; rect: DOMRect; itemOnly?: boolean } | null>(null);
  // The selected row shows its details. Closed, the list reads as plain rows until one is opened again;
  // the details of the row that was closed stay mounted, so a reply in it is not lost.
  const [closed, setClosed] = useState<{ keptId: number } | null>(null);
  const [replyRequested, setReplyRequested] = useState(false);
  // D: the description / work item body in the preview's Context, folded per item.
  const [contextExpanded, setContextExpanded] = useState(false);
  // Shift+R: Claude's reply draft put into the reply box, per item.
  const [draft, setDraft] = useState<ReplySeed>();
  const sectionRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const filterInputRef = useRef<HTMLInputElement | null>(null);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);

  const { zoom, canZoomIn, canZoomOut, zoomIn, zoomOut, resetZoom } = usePreviewZoom();
  const filterBar = useDockFilter(filterInputRef, () => listRef.current?.focus());

  const { organizations, readOnly, insightEnabled, tabCounts } = useInboxMeta(organizationId);

  const { entries: fetchedEntries, groupCounts, columnUniqueValues, isLoading, error, refetch } = useInboxEntries({
    tab,
    group,
    organizationId,
    filterText,
    columnFilters,
  });
  const stateChanges = useInboxStateChanges({
    entries: fetchedEntries,
    tab,
    onReselect: (target) => moveSelectionTo(target),
  });
  const entries = stateChanges.visibleEntries;
  const checked = useInboxChecked(entries);

  // A sync can add rows above the selected one; the same conversation stays
  // selected. moveSelectionTo records its target in selectedIdRef too, so an
  // explicit pick in the same update (undo's reselect) is the one followed.
  const { selectedIndex: index, setSelectedIndex, selectedIdRef } = useFollowedSelection(entries);
  const selected: InboxEntry | null = entries[index] ?? null;

  const open = !closed;
  const shownItem = open || closed.keptId === selected?.id ? selected : null;
  const detail = useInboxDetail(shownItem);
  const reminder = useInboxReminder(selected);
  // The Agent panel follows the selected entry's pull request / work item.
  usePublishAgentSubject(selected ? inboxAgentSubject(selected) : null);
  usePublishAgentListScope(inboxAgentList(entries, tab, filterText));

  useEffect(() => {
    setContextExpanded(false);
    setDraft(undefined);
    setTimeMenu(null);
    setReplyRequested(false);
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const mentionSearch = useMemo(
    () => createPrMentionSearch(selected?.organizationId),
    [selected?.organizationId],
  );
  const resolveImageSource = useCallback(
    (url: string) =>
      fetchWorkItemImageCached({ organizationId: selected?.organizationId ?? "", url }),
    [selected?.organizationId],
  );

  const [scroll] = useState(createInboxScroll);
  const listFocus = useInboxListFocus({ listRef, sectionRef, rowRefs, index, entries, scrollRowIntoView: scroll.scrollRowIntoView });
  const { focusList, focusRow } = listFocus;

  const parkingFocusRef = useRef(false);
  function moveSelectionTo(next: number) {
    const target = clamp(next, 0, entries.length - 1);
    selectedIdRef.current = entries[target]?.id ?? null;
    // Parking focus on the list must not bounce it straight back to the old row.
    parkingFocusRef.current = true;
    parkGridFocus(rowRefs.current[target]);
    parkingFocusRef.current = false;
    setSelectedIndex(target);
    // The target row may not have mounted yet (opening it scrolls it into the
    // virtual window first). Park focus on the list then; useInboxListFocus moves it
    // onto the row once it mounts, instead of losing it to <body>.
    window.setTimeout(() => {
      if (!focusRow(target)) listRef.current?.focus({ preventScroll: true });
    }, 0);
  }

  /**
   * The item leaves the list at once, so the next row is selected and the list
   * keeps focus. A reply can finish posting after the user moved on; focus then
   * stays where they are working.
   */
  function changeState(entry: InboxEntry, state: InboxTab, snoozedUntil?: string, resolved = false) {
    const stillSelected = selectedIdRef.current === entry.id;
    stateChanges.changeState(entry, state, snoozedUntil, { resolved });
    if (stillSelected) focusList();
  }

  /** E / Z on marked items applies to all of them; with none marked it is the selected row. */
  function changeMarkedOrSelected(entry: InboxEntry, state: InboxTab, snoozedUntil?: string) {
    if (checked.checkedEntries.length === 0) return changeState(entry, state, snoozedUntil);
    stateChanges.changeStates(checked.checkedEntries, state, snoozedUntil);
    checked.clear();
    focusList();
  }

  function closeRow() {
    if (open && selected) setClosed({ keptId: selected.id });
  }

  /** Back from the details to their row, which may have been scrolled away. */
  function returnToRow() {
    scroll.reveal();
    focusList();
  }

  function requestReply() {
    setClosed(null);
    setReplyRequested(true);
  }
  const clearReplyRequest = useCallback(() => setReplyRequested(false), []);

  const openInApp = openInboxEntryInApp;

  // Notes can be asked for on any open comment item (beyond the few each sync
  // writes, or again after a failure) while summaries are on and none is running.
  function canGenerateInsight(entry: InboxEntry | null): entry is InboxEntry {
    return (
      insightEnabled &&
      tab === "open" &&
      entry !== null &&
      INSIGHT_KINDS.includes(entry.kind) &&
      entry.insight?.status !== "pending"
    );
  }

  function generateInsight(entry: InboxEntry) {
    generateActionInboxInsight(entry.id).catch((error: unknown) => {
      pushToast(`Could not start the notes: ${commandErrorMessage(error)}`);
    });
  }

  function applyReplyDraft(text: string) {
    if (readOnly || !text) return;
    setClosed(null);
    setDraft((current) => ({ text, key: (current?.key ?? 0) + 1 }));
  }
  const openInBrowser = openInboxEntryInBrowser;
  const openLink = (link: InboxLink) => selected && openInboxLink(link, selected.organizationId);

  async function replyAndFinish(content: string) {
    if (!selected) return;
    const entry = selected;
    await detail.reply(content);
    changeState(entry, "done");
  }

  /** Ctrl+Shift+Enter in the reply box: one step for "answered, and the thread is settled". */
  async function replyResolveAndFinish(content: string) {
    if (!selected) return;
    const entry = selected;
    await detail.reply(content);
    try {
      await detail.setResolved(true);
    } catch {
      // The reply is posted, so the draft must clear; the item stays open and
      // the details show why the thread could not be resolved.
      return;
    }
    changeState(entry, "done", undefined, true);
  }

  async function toggleThreadStatus() {
    if (!selected || !detail.thread) return;
    const entry = selected;
    const resolving = !detail.thread.isResolved;
    if (!(await detail.setResolved(resolving).then(() => true, () => false))) return; // the details show why
    // Resolving handles the item; reactivating a thread leaves it where it is.
    if (resolving) changeState(entry, "done", undefined, true);
  }

  async function commentAndFinish(markdown: string) {
    if (!selected) return;
    const entry = selected;
    await detail.commentOnWorkItem(markdown);
    changeState(entry, "done");
  }

  /** Where the Z / W menus open: under the selected row (or the list when it is not drawn). */
  function selectedRowRect(): DOMRect | null {
    const row = rowRefs.current[index];
    const anchor = row?.isConnected ? row : scroll.getScroller();
    return anchor ? anchor.getBoundingClientRect() : null;
  }

  function openSnoozeMenu() {
    if (!selected || tab !== "open") return;
    const rect = selectedRowRect();
    if (rect) setTimeMenu({ kind: "snooze", entryId: selected.id, rect });
  }

  function openReminderMenu() {
    if (!selected) return;
    const rect = selectedRowRect();
    if (rect) setTimeMenu({ kind: "reminder", entryId: selected.id, rect });
  }

  function openColumnFilter(column: InboxFilterColumn, anchorEl: HTMLButtonElement) {
    filterButtonRef.current = anchorEl;
    setFilterAnchorRect(anchorEl.getBoundingClientRect());
    setOpenFilterCol(column);
  }

  function closeColumnFilter() {
    setOpenFilterCol(null);
    setFilterAnchorRect(null);
  }

  /** Every column-filter change narrows the list, so the selection restarts at the top. */
  function updateColumnFilters(update: (prev: typeof columnFilters) => typeof columnFilters) {
    setColumnFilters(update);
    setSelectedIndex(0);
  }

  function switchTab(next: InboxTab) {
    setTab(next);
    setSelectedIndex(0);
  }

  const handleListKeyDown = inboxListKeyHandler({
    selected, entries, index, tab, checked, stateChanges, detail, readOnly,
    filterBar, moveSelectionTo, openInBrowser, openInApp, toggleThreadStatus,
    changeMarkedOrSelected, setContextExpanded, scroll, openSnoozeMenu, openReminderMenu,
    canGenerateInsight, generateInsight, applyReplyDraft, openLink,
    open, onOpenRow: () => setClosed(null), onCloseRow: closeRow, requestReply,
    onEnterRow: () => previewRef.current?.focus({ preventScroll: true }),
  });

  /**
   * Keys inside the open details. The item's shortcuts work there as on its
   * row, except those a focused control or the scroll position needs.
   */
  function handleDetailKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (handlePreviewZoomKey(event, { zoomIn, zoomOut, resetZoom })) return;
    if (event.defaultPrevented || isEditableTarget(event.target)) return;
    const onDetail = event.target === event.currentTarget;
    if (event.key === "Escape" || (event.key === "ArrowLeft" && onDetail)) {
      event.preventDefault();
      returnToRow();
      return;
    }
    if ((event.target as HTMLElement).closest("[role='menu'], [role='separator'], [role='slider'], select")) return;
    if (LOCAL_DETAIL_KEYS.has(event.key) && !event.ctrlKey && !(event.key === "Enter" && event.shiftKey && onDetail)) return;
    handleListKeyDown(event);
  }

  /** A click opens a row, and closes the one that is open. */
  function toggleRow(target: number) {
    if (open && target === index) {
      closeRow();
      focusRow(target);
      return;
    }
    selectedIdRef.current = entries[target]?.id ?? null;
    setSelectedIndex(target);
    setClosed(null);
    focusRow(target);
  }

  const threadUrl = selected && isThreadItem(selected) ? threadWebUrl(selected.webUrl, selected.threadId) : null;
  const toolbar = selected ? (
    <InboxPreviewToolbar
      zoom={{ zoom, canZoomIn, canZoomOut, onZoomIn: zoomIn, onZoomOut: zoomOut, onResetZoom: resetZoom }}
      canOpenInBrowser={!!selected.webUrl}
      canCopyLink={!!selected.webUrl}
      onOpenInApp={() => openInApp(selected)}
      onOpenInBrowser={() => openInBrowser(selected)}
      onCopyLink={() => selected.webUrl && void navigator.clipboard?.writeText(selected.webUrl)}
      onAskAgent={() => openAgentPanel(agentRequestOf(selected))}
      onRemind={openReminderMenu}
      onOpenThread={threadUrl ? () => void openExternalUrl(threadUrl).catch(() => undefined) : undefined}
    />
  ) : null;

  const panels: DockablePanelSpec[] = [
    {
      id: "list",
      title: "Items",
      minWidth: 340,
      headerActions: (
        <InboxListHeader
          group={group}
          groupCounts={groupCounts}
          onGroupChange={(value) => {
            setGroup(value);
            setSelectedIndex(0);
          }}
          onFocusList={() => listRef.current?.focus()}
          tab={tab}
          onLeaveTab={() => {
            switchTab("open");
            focusList();
          }}
          organizations={organizations}
          organizationId={organizationId}
          onOrganizationChange={(id) => {
            setOrganizationId(id);
            setSelectedIndex(0);
          }}
          filterText={filterText}
          onFilterTextChange={(value) => {
            setFilterText(value);
            setSelectedIndex(0);
          }}
          filterBar={filterBar}
          filterInputRef={filterInputRef}
          columnFilters={{ columnFilters, onOpenFilter: openColumnFilter, onClear: () => updateColumnFilters(() => ({})) }}
        />
      ),
      content: (
        <InboxListPane
          tab={tab}
          group={group}
          tabCounts={tabCounts}
          onTabChange={switchTab}
          filterText={filterText}
          columnFilters={columnFilters}
          listRef={listRef}
          sectionRef={sectionRef}
          focusHandlers={listFocus}
          onFocusList={() => {
            if (!parkingFocusRef.current) focusRow(index);
          }}
          rowRefs={rowRefs}
          scroll={scroll}
          entries={entries}
          selectedIndex={index}
          open={open}
          detailLoading={detail.isLoading}
          detail={
            shownItem ? (
              <InboxPreview
                item={shownItem}
                tab={tab}
                zoom={zoom}
                detail={detail}
                readOnly={readOnly}
                previewRef={previewRef}
                toolbar={toolbar}
                mentionSearch={mentionSearch}
                resolveImageSource={resolveImageSource}
                onKeyDown={handleDetailKeyDown}
                onLeave={returnToRow}
                onClose={() => {
                  closeRow();
                  returnToRow();
                }}
                onReply={replyAndFinish}
                onReplyAndResolve={replyResolveAndFinish}
                onToggleStatus={() => void toggleThreadStatus()}
                onComment={commentAndFinish}
                onDone={() => changeState(shownItem, "done")}
                onReopen={() => changeState(shownItem, "open")}
                onSnooze={(rect) => setTimeMenu({ kind: "snooze", entryId: shownItem.id, rect, itemOnly: true })}
                onOpenDiff={() => openInApp(shownItem)}
                onOpenLink={openLink}
                contextExpanded={contextExpanded}
                onToggleContext={() => setContextExpanded((value) => !value)}
                draft={draft}
                onUseDraft={applyReplyDraft}
                onGenerateInsight={canGenerateInsight(shownItem) ? () => generateInsight(shownItem) : undefined}
                replyRequested={replyRequested}
                onReplyRequestHandled={clearReplyRequest}
              />
            ) : null
          }
          checkedIds={checked.ids}
          isLoading={isLoading}
          error={error ? commandErrorMessage(error) : null}
          onRetry={refetch}
          onToggle={toggleRow}
          onOpen={openInApp}
          onKeyDown={handleListKeyDown}
          undo={stateChanges.undo}
          onUndo={() => {
            stateChanges.undoLast();
            focusList();
          }}
        />
      ),
    },
  ];

  return (
    <div
      className="flex min-h-0 flex-1"
      onKeyDown={(event) => {
        if (
          !event.defaultPrevented && !isEditableTarget(event.target) &&
          event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey &&
          event.key === "Enter" && selected
        ) {
          event.preventDefault();
          openInBrowser(selected);
        }
      }}
    >
      <DockableWorkspace storageKey={LAYOUT_STORAGE_KEY} panels={panels} />

      {openFilterCol && filterAnchorRect ? (
        <InboxColumnFilterMenu
          column={openFilterCol}
          anchorRect={filterAnchorRect}
          values={columnUniqueValues[openFilterCol] ?? []}
          filters={columnFilters}
          onChange={updateColumnFilters}
          restoreFocusRef={filterButtonRef}
          onClose={closeColumnFilter}
        />
      ) : null}

      {timeMenu && selected?.id === timeMenu.entryId ? (
        <InboxTimeMenu
          kind={timeMenu.kind}
          rect={timeMenu.rect}
          entry={selected}
          reminder={reminder}
          onSnooze={(until) => {
            setTimeMenu(null);
            if (timeMenu.itemOnly) changeState(selected, "snoozed", until);
            else changeMarkedOrSelected(selected, "snoozed", until);
          }}
          onClose={() => setTimeMenu(null)}
        />
      ) : null}
    </div>
  );
}
