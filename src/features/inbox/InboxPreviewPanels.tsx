import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import type { PrThread, WorkItemComment, WorkItemPreview } from "@/lib/azdoCommands";
import type { MentionSearch } from "@/features/pull-requests/prMentionSearch";
import type { SelectedMention } from "@/features/work-items/workItemMentions";
import { CommentComposer } from "@/features/pull-requests/CommentComposer";
import { RichHtmlFrame } from "@/features/work-items/RichHtmlFrame";
import { commentRichHtml } from "@/features/work-items/workItemHtml";
import { MarkdownView } from "@/lib/markdown";
import { useMentionIdentityNames } from "@/lib/useMentionIdentityNames";
import { InboxMessages, newCommentIds, storedMessage, type InboxMessage } from "./InboxMessages";
import type { InboxEntry, InboxTab } from "./inboxPresentation";

/** Text to start the reply box with; a new `key` remounts the composer with it. */
export type ReplySeed = { text: string; key: number };

export const ACTION_BUTTON =
  "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-border bg-card px-2 py-1 text-xs font-medium hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export function Kbd({ children }: { children: string }) {
  return <kbd className="rounded border border-border bg-muted px-1 text-2xs font-mono">{children}</kbd>;
}

export type ConversationProps = {
  item: InboxEntry;
  tab: InboxTab;
  loading: boolean;
  busy: boolean;
  readOnly: boolean;
  mentionSearch: MentionSearch;
  resolveImageSource: (url: string) => Promise<string | null>;
  draft?: ReplySeed;
  /** Esc in the reply box. */
  onLeave: () => void;
  /** What went wrong, right above the reply box. */
  error: ReactNode;
  /** The Done / Snooze row under the reply box. */
  actions: ReactNode;
};

/** The reply box and the actions, kept at the bottom of the view while the conversation is on screen. */
function ReplyArea({ error, actions, children }: { error: ReactNode; actions: ReactNode; children?: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 bg-card pb-2">
      {children ? <div className="rounded-b border border-t-0 border-border px-3 py-2">{children}</div> : null}
      {error}
      {actions}
    </div>
  );
}

function withStored(messages: InboxMessage[], item: InboxEntry, tab: InboxTab): InboxMessage[] {
  const stored = messages.some((message) => message.id === item.commentId) ? null : storedMessage(item, tab);
  return stored ? [...messages, stored] : messages;
}

/** An item without a conversation to load or answer: kinds of older versions, or one that could not be loaded. */
export function StoredPanel({ item, tab, note, error, actions }: Pick<ConversationProps, "item" | "tab" | "error" | "actions"> & { note?: ReactNode }) {
  return (
    <>
      <InboxMessages messages={withStored([], item, tab)} keepFirst note={note} />
      <ReplyArea error={error} actions={actions} />
    </>
  );
}

const READ_ONLY = <p className="text-2xs text-muted-foreground">Read-only validation mode: replies and status changes are disabled.</p>;

export function ThreadPanel({
  item, tab, thread, loading, busy, readOnly, mentionSearch, resolveImageSource, onReply, onReplyAndResolve,
  onLeave, draft, error, actions,
}: ConversationProps & {
  thread: PrThread | null;
  onReply: (content: string) => Promise<void>;
  /** Ctrl+Shift+Enter in the reply box: reply, then resolve the thread. */
  onReplyAndResolve: (content: string) => Promise<void>;
}) {
  const comments = thread?.comments.filter((comment) => !comment.isSystem) ?? [];
  const mentionDisplayNames = useMentionIdentityNames(item.organizationId, comments.map((comment) => comment.content));
  if (!thread) {
    const note = loading
      ? "Loading the conversation…"
      : error ? undefined : "This thread is no longer on the pull request (it may have been deleted). Mark the item Done to clear it.";
    return <StoredPanel item={item} tab={tab} note={note} error={error} actions={actions} />;
  }
  const fresh = newCommentIds(comments, item, tab);
  const messages = comments.map((comment): InboxMessage => ({
    id: comment.id,
    author: comment.author,
    date: comment.publishedDate,
    isNew: fresh.has(comment.id) && !comment.isMine,
    body: (
      <MarkdownView
        text={comment.content ?? ""}
        className="break-words text-base"
        resolveImageSource={resolveImageSource}
        baseUrl={item.webUrl}
        mentionDisplayNames={mentionDisplayNames}
      />
    ),
  }));
  return (
    <>
      <InboxMessages
        messages={withStored(messages, item, tab)}
        keepFirst
        note={thread.isResolved ? <span className="inline-flex items-center gap-1"><Check className="h-3 w-3" aria-hidden="true" /> This thread is resolved.</span> : undefined}
      />
      <ReplyArea error={error} actions={actions}>
        {readOnly ? READ_ONLY : (
          <div data-inbox-composer="true">
            <CommentComposer
              key={draft?.key ?? 0}
              initialValue={draft?.text ?? ""}
              autoFocus={!!draft}
              placeholder={item.author ? `Reply to ${item.author}…` : "Reply…"}
              shortcutButtons
              submitLabel="Reply + Done"
              busy={busy}
              mentionSearch={mentionSearch}
              imageTarget={item.repositoryId && item.webUrl?.includes("/_git/") ? {
                organizationId: item.organizationId,
                projectId: item.projectId,
                pr: { repositoryId: item.repositoryId, pullRequestId: item.subjectId },
              } : undefined}
              onSubmit={onReply}
              onAltSubmit={thread.isResolved ? undefined : onReplyAndResolve}
              altSubmitLabel={thread.isResolved ? undefined : "Reply + Resolve"}
              altSubmitHint={thread.isResolved ? undefined : "Ctrl+Shift+Enter to post & resolve"}
              onEscape={onLeave}
            />
          </div>
        )}
      </ReplyArea>
    </>
  );
}

/**
 * Work item comments have no reply threads, so a reply is a new comment that
 * quotes the comment and @mentions its author (a real, notifying mention when
 * the author's id is known).
 */
export function workItemReplyDraft(comment: WorkItemComment): {
  text: string;
  mentions: SelectedMention[];
} {
  const plain =
    new DOMParser().parseFromString(comment.text ?? "", "text/html").body.textContent ?? "";
  const line = plain.replace(/\s+/g, " ").trim();
  const quote = line.length > 120 ? `${line.slice(0, 119)}…` : line;
  const name = comment.createdBy;
  return {
    text: `${quote ? `> ${quote}\n\n` : ""}${name ? `@${name} ` : ""}`,
    mentions:
      name && comment.createdById
        ? [{ id: comment.createdById, displayName: name, uniqueName: comment.createdByUniqueName ?? null }]
        : [],
  };
}

/** A work item's discussion, oldest comment first as in a pull request thread. */
export function WorkItemPanel({
  item, tab, workItem, loading, busy, readOnly, mentionSearch, resolveImageSource, onComment, onLeave, draft, error, actions,
}: ConversationProps & {
  workItem: WorkItemPreview | null;
  onComment: (markdown: string) => Promise<void>;
}) {
  // The comment being answered; `key` remounts the composer with its draft.
  const [replyTo, setReplyTo] = useState<{ comment: WorkItemComment; key: number } | null>(null);
  const composerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!replyTo) return;
    const textarea = composerRef.current?.querySelector("textarea");
    textarea?.focus({ preventScroll: true });
    textarea?.setSelectionRange(textarea.value.length, textarea.value.length);
  }, [replyTo]);
  // A reply draft from Claude's notes replaces any reply in progress.
  useEffect(() => {
    if (draft) setReplyTo(null);
  }, [draft]);

  const mentionDisplayNames = useMentionIdentityNames(
    item.organizationId,
    workItem?.comments.flatMap((comment) => [comment.text, comment.renderedText]) ?? [],
  );

  if (!workItem) {
    return <StoredPanel item={item} tab={tab} note={loading ? "Loading the discussion…" : undefined} error={error} actions={actions} />;
  }
  // The service lists the newest first.
  const comments = [...workItem.comments].reverse();
  const fresh = newCommentIds(comments, item, tab);
  const messages = comments.map((comment): InboxMessage => ({
    id: comment.id,
    author: comment.createdBy,
    date: comment.createdDate,
    isNew: fresh.has(comment.id),
    action: readOnly ? undefined : (
      <button
        type="button"
        data-inbox-mention-reply={comment.id === item.commentId ? "true" : undefined}
        onClick={() => setReplyTo((current) => ({ comment, key: (current?.key ?? 0) + 1 }))}
        className="rounded px-1 text-xs font-medium text-link hover:underline focus:outline-none focus:ring-2 focus:ring-ring"
      >
        Reply
      </button>
    ),
    body: (
      // The frame pads its text; line it up with the name above.
      <div className="-ml-2"><RichHtmlFrame
        baseUrl={workItem.webUrl}
        density="compact"
        framed={false}
        html={commentRichHtml(comment.renderedText, comment.text, mentionDisplayNames)}
        lazy
        title={`Comment by ${comment.createdBy ?? "Unknown"}`}
        resolveImageSource={resolveImageSource}
        minHeight={22}
      /></div>
    ),
  }));
  return (
    <>
      <InboxMessages messages={withStored(messages, item, tab)} keepFirst={false} />
      <ReplyArea error={error} actions={actions}>
        {readOnly ? READ_ONLY : (
          <div ref={composerRef} data-inbox-composer="true">
            {replyTo ? (
              <div className="mb-0.5 flex items-center gap-1.5 text-2xs text-muted-foreground">
                <span>Replying to {replyTo.comment.createdBy ?? "Unknown"}</span>
                <button
                  type="button"
                  onClick={() => setReplyTo(null)}
                  className="rounded px-1 hover:text-foreground hover:underline focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  Cancel
                </button>
              </div>
            ) : null}
            <CommentComposer
              key={`${replyTo?.key ?? 0}:${draft?.key ?? 0}`}
              autoFocus={!replyTo && !!draft}
              shortcutButtons
              placeholder={replyTo ? "Reply…" : "Comment…"}
              submitLabel={replyTo ? "Reply + Done" : "Comment + Done"}
              initialValue={replyTo ? workItemReplyDraft(replyTo.comment).text : (draft?.text ?? "")}
              initialMentions={replyTo ? workItemReplyDraft(replyTo.comment).mentions : undefined}
              busy={busy}
              mentionSearch={mentionSearch}
              imageTarget={{ organizationId: item.organizationId, projectId: item.projectId }}
              onSubmit={onComment}
              onSubmitted={() => setReplyTo(null)}
              onEscape={onLeave}
            />
          </div>
        )}
      </ReplyArea>
    </>
  );
}
