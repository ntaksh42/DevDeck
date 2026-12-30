import type { KeyboardEvent } from "react";
import { isEditableTarget, revealPane } from "@/lib/utils";
import { openAgentPanel } from "@/components/agent/agentSubject";
import { agentRequestOf, isThreadItem, isWorkItemItem, type InboxEntry, type InboxLink, type InboxPaneRequest, type InboxTab } from "./inboxPresentation";
import type { useInboxChecked } from "./useInboxChecked";
import type { useInboxStateChanges } from "./useInboxStateChanges";
import type { useInboxDetail } from "./useInboxDetail";
import type { InboxItemActions } from "./useInboxItemActions";
import { VOTES, type VoteValue } from "@/features/pull-requests/PrVoteButtons";

/** The vote a key casts, the same keys as in My Reviews. */
function voteOfKey(key: string): VoteValue | undefined {
  return key === "0" ? 0 : VOTES.find((option) => option.key.toLowerCase() === key)?.vote;
}

/** The reply box; for a work item, a reply to the comment that mentions you when it is shown. */
export function focusInboxReply(preview: HTMLElement | null) {
  const reply = preview?.querySelector<HTMLElement>('[data-inbox-mention-reply="true"]');
  if (reply) reply.click();
  else preview?.querySelector<HTMLElement>('[data-inbox-composer="true"] textarea')?.focus({ preventScroll: true });
}

export function inboxListKeyHandler({
  selected, entries, index, tab, checked, stateChanges, detail, actions, readOnly,
  filterBar, moveSelectionTo, openInBrowser, openInApp,
  changeMarkedOrSelected, setContextExpanded, scrollPreview, openSnoozeMenu, openReminderMenu,
  canGenerateInsight, generateInsight, applyReplyDraft, openLink,
  focusPreview, requestInPane,
}: {
  selected: InboxEntry | null;
  entries: InboxEntry[];
  index: number;
  tab: InboxTab;
  checked: ReturnType<typeof useInboxChecked>;
  stateChanges: ReturnType<typeof useInboxStateChanges>;
  detail: ReturnType<typeof useInboxDetail>;
  actions: InboxItemActions;
  readOnly: boolean;
  filterBar: { onOpen: () => void };
  moveSelectionTo: (index: number) => void;
  openInBrowser: (entry: InboxEntry) => void;
  openInApp: (entry: InboxEntry) => void;
  changeMarkedOrSelected: (entry: InboxEntry, state: InboxTab) => void;
  setContextExpanded: (update: (value: boolean) => boolean) => void;
  /** Reads on in the conversation without moving focus off the list. */
  scrollPreview: (direction: 1 | -1) => void;
  openSnoozeMenu: () => void;
  openReminderMenu: () => void;
  canGenerateInsight: (entry: InboxEntry | null) => entry is InboxEntry;
  generateInsight: (entry: InboxEntry) => void;
  applyReplyDraft: (text: string) => void;
  openLink: (link: InboxLink) => void;
  focusPreview: () => void;
  requestInPane: (target: InboxPaneRequest["target"]) => void;
}) {
  return function handleListKeyDown(event: KeyboardEvent) {
    if (isEditableTarget(event.target)) return;
    if (event.altKey || event.metaKey) return;
    if (event.ctrlKey) {
      if (event.key === "Enter" && selected) {
        event.preventDefault();
        openInBrowser(selected);
      } else if (event.key.toLowerCase() === "m" && !event.shiftKey && selected) {
        event.preventDefault();
        requestInPane("reply");
      }
      return;
    }
    const key = event.key;
    if (key === "/") {
      event.preventDefault();
      filterBar.onOpen();
      return;
    }
    if (key === "Escape" && checked.ids.size > 0) {
      event.preventDefault();
      checked.clear();
      return;
    }
    if (key.toLowerCase() === "u" && !event.shiftKey) {
      // Works on an emptied list too: undoing the last item brings it back.
      if (stateChanges.undoLast()) event.preventDefault();
      return;
    }
    if (entries.length === 0) return;
    if (event.shiftKey && key === "Enter") {
      event.preventDefault();
      if (selected) openInApp(selected);
      return;
    }
    const lower = key.toLowerCase();
    if (event.shiftKey && (key === "ArrowDown" || key === "ArrowUp")) {
      // Extends the marked range over the row being left and the one entered.
      event.preventDefault();
      const next = index + (key === "ArrowDown" ? 1 : -1);
      checked.add(entries[index], entries[next]);
      moveSelectionTo(next);
    } else if (key === "ArrowDown" || lower === "j") {
      event.preventDefault();
      moveSelectionTo(index + 1);
    } else if (key === "ArrowUp" || lower === "k") {
      event.preventDefault();
      moveSelectionTo(index - 1);
    } else if (key === "Home") {
      event.preventDefault();
      moveSelectionTo(0);
    } else if (key === "End") {
      event.preventDefault();
      moveSelectionTo(entries.length - 1);
    } else if (key === "PageDown") {
      event.preventDefault();
      moveSelectionTo(index + 10);
    } else if (key === "PageUp") {
      event.preventDefault();
      moveSelectionTo(index - 10);
    } else if (key === "Enter" || key === "ArrowRight") {
      event.preventDefault();
      focusPreview();
    } else if (!selected) {
      return;
    } else if (actions.voting && !event.shiftKey && voteOfKey(lower) !== undefined && !(lower === "x" && checked.ids.size > 0)) {
      // While rows are marked, X goes on marking: a slip must not reject a pull request.
      event.preventDefault();
      if (!event.repeat) actions.voting.vote(voteOfKey(lower)!);
    } else if (lower === "s" && !event.shiftKey) {
      if (actions.start && !event.repeat) {
        event.preventDefault();
        actions.start.run();
      }
    } else if (lower === "o") {
      event.preventDefault();
      openInBrowser(selected);
    } else if (lower === "e" && event.shiftKey) {
      // Resolve + Done, the same as the preview's button.
      if (tab === "open" && isThreadItem(selected) && detail.thread && !detail.thread.isResolved && !readOnly) {
        event.preventDefault();
        void actions.toggleThreadStatus();
      }
    } else if (lower === "x") {
      event.preventDefault();
      checked.toggle(selected);
    } else if (lower === "e") {
      event.preventDefault();
      changeMarkedOrSelected(selected, tab === "done" ? "open" : "done");
    } else if (lower === "d") {
      event.preventDefault();
      const opened = revealPane("conversation");
      setContextExpanded((value) => opened || !value);
    } else if (key === " ") {
      event.preventDefault();
      if (!revealPane("conversation")) scrollPreview(event.shiftKey ? -1 : 1);
    } else if (lower === "z") {
      event.preventDefault();
      if (tab === "snoozed") changeMarkedOrSelected(selected, "open");
      else openSnoozeMenu();
    } else if (lower === "w") {
      event.preventDefault();
      openReminderMenu();
    } else if (lower === "i") {
      if (canGenerateInsight(selected)) {
        event.preventDefault();
        generateInsight(selected);
      }
    } else if (lower === "r" && event.shiftKey) {
      if (selected.insight?.replyDraft) {
        event.preventDefault();
        applyReplyDraft(selected.insight.replyDraft);
      }
    } else if (lower === "m" && !event.shiftKey) {
      event.preventDefault();
      requestInPane("reply");
    } else if (lower === "a") {
      if (isWorkItemItem(selected) && !readOnly) {
        event.preventDefault();
        requestInPane("assignee");
      }
    } else if (lower === "q") {
      event.preventDefault();
      openAgentPanel(agentRequestOf(selected));
    } else if (lower === "c") {
      event.preventDefault();
      if (selected.webUrl) void navigator.clipboard?.writeText(selected.webUrl);
    } else if (/^[1-9]$/.test(key)) {
      const link = detail.links[Number(key) - 1];
      if (link) {
        event.preventDefault();
        openLink(link);
      }
    }
  };
}
