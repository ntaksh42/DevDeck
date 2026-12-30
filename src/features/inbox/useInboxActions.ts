import { commandErrorMessage, generateActionInboxInsight } from "@/lib/azdoCommands";
import { saveCommentDraft } from "@/features/pull-requests/commentDrafts";
import { pushToast } from "@/lib/toast";
import { inboxDraftKey, type ReplySeed } from "./InboxPreviewPanels";
import type { InboxEntry, InboxTab } from "./inboxPresentation";
import type { InboxDetail } from "./useInboxDetail";

/** Comment kinds Claude can write notes for (matches the backend). */
export const INSIGHT_KINDS: string[] = ["pr_mention", "pr_group_mention", "pr_reply", "wi_mention", "wi_reply"];

/** Reply, comment, resolve and insight actions for the currently selected Inbox item. */
export function useInboxActions({
  selected,
  detail,
  tab,
  readOnly,
  insightEnabled,
  changeState,
  showConversation,
  setDraft,
}: {
  selected: InboxEntry | null;
  detail: InboxDetail;
  tab: InboxTab;
  readOnly: boolean;
  insightEnabled: boolean;
  changeState: (entry: InboxEntry, state: InboxTab, snoozedUntil?: string, resolved?: boolean) => void;
  showConversation: (passive?: boolean) => void;
  setDraft: React.Dispatch<React.SetStateAction<ReplySeed | undefined>>;
}) {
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
    if (readOnly || !text || !selected) return;
    saveCommentDraft(inboxDraftKey(selected), { text, mentions: [] });
    showConversation();
    setDraft((current) => ({ text, key: (current?.key ?? 0) + 1 }));
  }

  async function replyAndFinish(content: string) {
    if (!selected) return;
    const entry = selected;
    await detail.reply(content);
    changeState(entry, "done");
  }

  async function replyOnly(content: string) {
    if (!selected) return;
    await detail.reply(content);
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
    if (!(await detail.setResolved(resolving).then(() => true, () => false))) return;
    // Resolving handles the item; reactivating a thread leaves it where it is.
    if (resolving) changeState(entry, "done", undefined, true);
  }

  async function commentAndFinish(markdown: string) {
    if (!selected) return;
    const entry = selected;
    await detail.commentOnWorkItem(markdown);
    changeState(entry, "done");
  }

  async function commentOnly(markdown: string) {
    if (!selected) return;
    await detail.commentOnWorkItem(markdown);
  }

  return {
    canGenerateInsight,
    generateInsight,
    applyReplyDraft,
    replyAndFinish,
    replyOnly,
    replyResolveAndFinish,
    toggleThreadStatus,
    commentAndFinish,
    commentOnly,
  };
}
