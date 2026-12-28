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
import { scrollGridRowIntoView } from "@/lib/useGridVirtualizer";
import { useFollowedSelection } from "@/lib/useFollowedSelection";
import { parkGridFocus } from "@/lib/parkGridFocus";
import { handlePreviewZoomKey, usePreviewZoom } from "@/lib/usePreviewZoom";
import { activeColumnFilterCount } from "@/lib/columnFilters";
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
import { useInboxSort } from "./inboxSort";
import { INBOX_ROW_HEIGHT } from "./InboxRow";
import { InboxPreview } from "./InboxPreview";
import { InboxPreviewToolbar } from "./InboxPreviewToolbar";
import type { ReplySeed } from "./InboxPreviewPanels";
import {
  agentRequestOf,
  hasConversation,
  inboxAgentSubject,
  isAssignmentItem,
  isThreadItem,
  type InboxEntry, type InboxGroup, type InboxLink, type InboxPaneRequest, type InboxTab,
} from "./inboxPresentation";
import { openInboxEntryInApp as openInApp, openInboxEntryInBrowser as openInBrowser, openInboxLink } from "./inboxNavigation";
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
const LAYOUT_STORAGE_KEY = "azdodeck:layout:inbox:dockview:v3";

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
  const [activateRequest, setActivateRequest] = useState<{ id: string; key: number }>();
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [paneRequest, setPaneRequest] = useState<InboxPaneRequest | null>(null);
  // D: the description / work item body in the preview's Context, folded per item.
  const [contextExpanded, setContextExpanded] = useState(false);
  // Shift+R: Claude's reply draft put into the reply box, per item.
  const [draft, setDraft] = useState<ReplySeed>();
  const listRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const filterInputRef = useRef<HTMLInputElement | null>(null);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);

  const { zoom, canZoomIn, canZoomOut, zoomIn, zoomOut, resetZoom } = usePreviewZoom();
  const filterBar = useDockFilter(filterInputRef, () => listRef.current?.focus());

  const { organizations, readOnly, insightEnabled, tabCounts } = useInboxMeta(organizationId);

  const { sort, sortBy } = useInboxSort();
  const { entries: fetchedEntries, groupCounts, columnUniqueValues, isLoading, error, refetch } = useInboxEntries({
    tab,
    group,
    organizationId,
    filterText,
    columnFilters,
    sort,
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
  const { selectedIndex: index, setSelectedIndex, selectedIdRef } = useFollowedSelection(`inbox:${tab}:${group}`, entries);
  const selected: InboxEntry | null = entries[index] ?? null;

  const detail = useInboxDetail(selected);
  const reminder = useInboxReminder(selected);
  // The Agent panel follows the selected entry's pull request / work item.
  usePublishAgentSubject(selected ? inboxAgentSubject(selected) : null);
  usePublishAgentListScope(inboxAgentList(entries, tab, filterText));

  /** Brings the conversation to the front of its dock group. `passive` leaves it folded if the user hid it. */
  function showConversation(passive = false) {
    setActivateRequest((current) => ({ id: "conversation", passive, key: (current?.key ?? 0) + 1 }));
  }
  useEffect(() => {
    if (selected) showConversation(true);
    // An assignment is read from its description; a comment from the conversation.
    setContextExpanded(!!selected && isAssignmentItem(selected));
    setDraft(undefined);
    setTimeMenu(null);
    setPaneRequest(null);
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

  const scrollRowIntoView = (target: number) => {
    if (scroller) scrollGridRowIntoView(scroller, target, INBOX_ROW_HEIGHT, entries.length);
  };
  const listFocus = useInboxListFocus({ listRef, rowRefs, index, entries, scrollRowIntoView });
  const { focusList, focusRow } = listFocus;

  const parkingFocusRef = useRef(false);
  function moveSelectionTo(next: number) {
    const target = clamp(next, 0, entries.length - 1);
    selectedIdRef.current = entries[target]?.id ?? null;
    // Parking focus on the list must not bounce it straight back to the old row.
    parkingFocusRef.current = true;
    parkGridFocus(rowRefs.current[target]);
    parkingFocusRef.current = false;
    scrollRowIntoView(target);
    setSelectedIndex(target);
    // The target row may not have mounted yet (it scrolls into the virtual
    // window first). Park focus on the list then; useInboxListFocus moves it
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

  /** Scrolls the conversation by about a page without moving focus off the list. */
  function scrollPreview(direction: 1 | -1) {
    const preview = previewRef.current;
    preview?.scrollBy({ top: direction * Math.max(preview.clientHeight * 0.9, 40) });
  }

  function requestInPane(target: InboxPaneRequest["target"]) {
    setPaneRequest({ target, from: document.activeElement });
    showConversation();
  }
  const clearPaneRequest = useCallback(() => setPaneRequest(null), []);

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
    showConversation();
    setDraft((current) => ({ text, key: (current?.key ?? 0) + 1 }));
  }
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
    const anchor = row?.isConnected ? row : scroller;
    return anchor ? anchor.getBoundingClientRect() : null;
  }

  function openSnoozeMenu() {
    if (!selected || tab !== "open") return;
    const rect = selectedRowRect();
    if (rect) setTimeMenu({ kind: "snooze", entryId: selected.id, rect });
  }

  function openReminderMenu() {
    if (!selected || !hasConversation(selected)) return;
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
    changeMarkedOrSelected, setContextExpanded, scrollPreview, openSnoozeMenu, openReminderMenu,
    canGenerateInsight, generateInsight, applyReplyDraft, openLink,
    requestInPane,
    focusPreview: () => {
      showConversation();
      // Bringing the panel to the front mounts it, or moves focus, first.
      window.setTimeout(() => previewRef.current?.focus({ preventScroll: true }), 0);
    },
  });

  /**
   * Keys inside the conversation. The item's shortcuts work there as on its
   * row, except those a focused control or the scroll position needs.
   */
  function handleDetailKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (handlePreviewZoomKey(event, { zoomIn, zoomOut, resetZoom })) return;
    if (event.defaultPrevented || isEditableTarget(event.target)) return;
    const onDetail = event.target === previewRef.current;
    if (event.key === "Escape") {
      event.preventDefault();
      focusList();
      return;
    }
    if ((event.target as HTMLElement).closest("[role='menu'], [role='separator'], [role='slider'], select")) return;
    if (LOCAL_DETAIL_KEYS.has(event.key) && !event.ctrlKey && !(event.key === "Enter" && event.shiftKey && onDetail)) return;
    handleListKeyDown(event);
  }

  const threadUrl = selected && isThreadItem(selected) ? threadWebUrl(selected.webUrl, selected.threadId) : null;
  const toolbar = (
    <InboxPreviewToolbar
      zoom={{ zoom, canZoomIn, canZoomOut, onZoomIn: zoomIn, onZoomOut: zoomOut, onResetZoom: resetZoom }}
      canOpenInApp={!!selected}
      canOpenInBrowser={!!selected?.webUrl}
      canCopyLink={!!selected?.webUrl}
      canAskAgent={!!selected}
      canRemind={!!selected && hasConversation(selected)}
      onOpenInApp={() => selected && openInApp(selected)}
      onOpenInBrowser={() => selected && openInBrowser(selected)}
      onCopyLink={() => selected?.webUrl && void navigator.clipboard?.writeText(selected.webUrl)}
      onAskAgent={() => selected && openAgentPanel(agentRequestOf(selected))}
      onRemind={openReminderMenu}
      onOpenThread={threadUrl ? () => void openExternalUrl(threadUrl).catch(() => undefined) : undefined}
    />
  );

  const panels: DockablePanelSpec[] = [
    {
      id: "list",
      title: "Items",
      minWidth: 340,
      listShare: 0.42,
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
          onClearColumnFilters={activeColumnFilterCount(columnFilters) > 0 ? () => updateColumnFilters(() => ({})) : undefined}
        />
      ),
      content: (
        <InboxListPane
          tab={tab}
          group={group}
          tabCounts={tabCounts}
          onTabChange={switchTab}
          filterText={filterText}
          header={{ sort, onSort: sortBy, columnFilters, onOpenFilter: openColumnFilter }}
          listRef={listRef}
          focusHandlers={listFocus}
          onFocusList={() => {
            if (!parkingFocusRef.current) focusRow(index);
          }}
          rowRefs={rowRefs}
          scroller={scroller}
          onScroller={setScroller}
          entries={entries}
          selectedIndex={index}
          checkedIds={checked.ids}
          isLoading={isLoading}
          error={error ? commandErrorMessage(error) : null}
          onRetry={refetch}
          onSelect={(target) => {
            selectedIdRef.current = entries[target]?.id ?? null;
            setSelectedIndex(target);
            focusRow(target);
          }}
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
    {
      id: "conversation",
      title: "Conversation",
      position: { relativeTo: "list", direction: "right" },
      initialWidth: 680,
      minWidth: 360,
      headerActions: toolbar,
      content: (
        <InboxPreview
          item={selected}
          tab={tab}
          zoom={zoom}
          detail={detail}
          readOnly={readOnly}
          previewRef={previewRef}
          mentionSearch={mentionSearch}
          resolveImageSource={resolveImageSource}
          onKeyDown={handleDetailKeyDown}
          onLeave={focusList}
          onReply={replyAndFinish}
          onReplyAndResolve={replyResolveAndFinish}
          onToggleStatus={() => void toggleThreadStatus()}
          onComment={commentAndFinish}
          onDone={() => selected && changeState(selected, "done")}
          onReopen={() => selected && changeState(selected, "open")}
          onSnooze={(rect) => selected && setTimeMenu({ kind: "snooze", entryId: selected.id, rect, itemOnly: true })}
          onOpenDiff={() => selected && openInApp(selected)}
          onOpenLink={openLink}
          contextExpanded={contextExpanded}
          onToggleContext={() => setContextExpanded((value) => !value)}
          draft={draft}
          onUseDraft={applyReplyDraft}
          onGenerateInsight={canGenerateInsight(selected) ? () => generateInsight(selected) : undefined}
          paneRequest={paneRequest}
          onPaneRequestHandled={clearPaneRequest}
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
      <DockableWorkspace storageKey={LAYOUT_STORAGE_KEY} panels={panels} activatePanel={activateRequest} />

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
