import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, Loader2 } from "lucide-react";
import type { PrThread, PullRequestReview, WorkItemComment, WorkItemPreview } from "@/lib/azdoCommands";
import type { MentionSearch } from "@/features/pull-requests/prMentionSearch";
import type { SelectedMention } from "@/features/work-items/workItemMentions";
import { CommentComposer } from "@/features/pull-requests/CommentComposer";
import { loadCommentDraft } from "@/features/pull-requests/commentDrafts";
import { RichHtmlFrame } from "@/features/work-items/RichHtmlFrame";
import { commentRichHtml } from "@/features/work-items/workItemHtml";
import { MarkdownView } from "@/lib/markdown";
import { useMentionIdentityNames } from "@/lib/useMentionIdentityNames";
import { InboxMessages, newCommentIds, storedMessage, type InboxMessage } from "./InboxMessages";
import type { InboxEntry, InboxTab } from "./inboxPresentation";

/** Text to start the reply box with; a new `key` remounts the composer with it. */
export type ReplySeed = { text: string; key: number };

export const ACTION_BUTTON =
  "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-border bg-card px-1.5 py-0.5 text-xs font-medium hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export function Kbd({ children }: { children: string }) {
  return <kbd className="rounded border border-border bg-muted px-1 text-2xs font-mono">{children}</kbd>;
}

export function inboxDraftKey(item: Pick<InboxEntry, "id" | "kind">): string {
  return item.kind.startsWith("wi_") ? `inbox:wi:${item.id}` : `inbox:pr:${item.id}`;
}

export type ConversationProps = {
  item: InboxEntry;
  tab: InboxTab;
  wide: boolean;
  loading: boolean;
  busy: boolean;
  readOnly: boolean;
  /** The work items a comment names, under it. */
  referencesOf: (commentId: number) => ReactNode;
  mentionSearch: MentionSearch;
  resolveImageSource: (url: string) => Promise<string | null>;
  draft?: ReplySeed;
  /** Esc in the reply box. */
  onLeave: () => void;
  /** What went wrong, right above the reply box. */
  error: ReactNode;
  /** Claude's notes, between the comments and the reply box. */
  notes: ReactNode;
};

const CAP_CLASS = "rounded border border-border bg-muted/60 px-1 text-2xs leading-4 text-muted-foreground";

function ComposerCapabilities({ templates }: { templates: boolean }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      <span className={CAP_CLASS} title="Type @ to mention someone">@</span>
      {templates ? <span className={CAP_CLASS} title="Type / for comment templates">/</span> : null}
      <span className={CAP_CLASS} title="Ctrl+V to paste an image">⌃V</span>
    </span>
  );
}

/** The reply box, kept at the bottom of the view while the conversation is on screen. */
export function ReplyArea({ error, children }: { error: ReactNode; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // What is focused above scrolls clear of this box (see `--covered-below` in index.css).
  useLayoutEffect(() => {
    const box = ref.current;
    const conversation = box?.parentElement;
    if (!box || !conversation) return;
    const tell = () => conversation.style.setProperty("--covered-below", `${box.offsetHeight}px`);
    tell();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(tell);
    observer?.observe(box);
    return () => {
      observer?.disconnect();
      conversation.style.removeProperty("--covered-below");
    };
  }, []);
  return (
    <div ref={ref} data-reply-area className="sticky bottom-0 z-10 rounded-b bg-card px-3 py-2 empty:hidden">
      {error}
      {children}
    </div>
  );
}

function withStored(messages: InboxMessage[], item: InboxEntry, tab: InboxTab): InboxMessage[] {
  const stored = messages.some((message) => message.id === item.commentId) ? null : storedMessage(item, tab);
  return stored ? [...messages, stored] : messages;
}

/** An item without a conversation to load or answer: kinds of older versions, or one that could not be loaded. */
export function StoredPanel({ item, tab, note, notes, error }: Pick<ConversationProps, "item" | "tab" | "error" | "notes"> & { note?: ReactNode }) {
  return (
    <>
      <InboxMessages messages={withStored([], item, tab)} keepFirst note={note} />
      {notes}
      <ReplyArea error={error} />
    </>
  );
}

/** A pull request that asks for the user's review: there is no comment to answer, so it says what is asked; Open diff above leads to it. */
export function ReviewRequestPanel({ review, loading, error }: Pick<ConversationProps, "loading" | "error"> & {
  review: PullRequestReview | null;
}) {
  const me = review?.reviewers.find((reviewer) => reviewer.isMe);
  const request = me && me.vote !== 0
    ? `You voted: ${me.voteLabel}. The next sync marks this item Done.`
    : `Your ${me?.isRequired ? "required " : ""}review is requested.`;
  return (
    <>
      <div className="flex items-center gap-2 px-3 py-2 text-sm">
        <span className="min-w-0 flex-1">
          {loading ? (
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Loading the pull request…
            </span>
          ) : request}
          {review && !review.description ? <span className="text-muted-foreground"> The pull request has no description.</span> : null}
        </span>
      </div>
      <ReplyArea error={error} />
    </>
  );
}

const READ_ONLY = <p className="text-2xs text-muted-foreground">Read-only validation mode: replies and status changes are disabled.</p>;

export function ThreadPanel({
  item, tab, wide, thread, loading, busy, readOnly, mentionSearch, resolveImageSource, onReply, onReplyOnly, onReplyAndResolve,
  referencesOf, onLeave, draft, error, notes,
}: ConversationProps & {
  thread: PrThread | null;
  onReply: (content: string) => Promise<void>;
  /** Posts the reply while leaving the Inbox item open. */
  onReplyOnly: (content: string) => Promise<void>;
  /** Ctrl+Shift+Enter in the reply box: reply, then resolve the thread. */
  onReplyAndResolve: (content: string) => Promise<void>;
}) {
  const comments = thread?.comments.filter((comment) => !comment.isSystem) ?? [];
  const mentionDisplayNames = useMentionIdentityNames(item.organizationId, comments.map((comment) => comment.content));
  if (!thread) {
    const note = loading
      ? (
        <span className="inline-flex items-center gap-1.5">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
          Loading the conversation…
        </span>
      )
      : error ? undefined : "This thread is no longer on the pull request (it may have been deleted). Mark the item Done to clear it.";
    return <StoredPanel item={item} tab={tab} note={note} error={error} notes={notes} />;
  }
  const fresh = newCommentIds(comments, item, tab);
  const messages = comments.map((comment): InboxMessage => ({
    id: comment.id,
    author: comment.author,
    date: comment.publishedDate,
    isNew: fresh.has(comment.id) && !comment.isMine,
    after: referencesOf(comment.id),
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
  const draftKey = inboxDraftKey(item);
  const hasStoredDraft = !!loadCommentDraft(draftKey);
  const line = thread.rightLine ?? thread.leftLine;
  const location = thread.filePath
    ? `!${item.subjectId} · ${thread.filePath.replace(/^\//, "")}${line != null ? `:${line}` : ""}`
    : `!${item.subjectId}`;

  return (
    <>
      <InboxMessages
        messages={withStored(messages, item, tab)}
        keepFirst
        note={thread.isResolved ? <span className="inline-flex items-center gap-1"><Check className="h-3 w-3" aria-hidden="true" /> This thread is resolved.</span> : undefined}
      />
      {notes}
      <ReplyArea error={error}>
        {readOnly ? READ_ONLY : (
          <div data-inbox-composer="true">
            <CommentComposer
              key={draft?.key ?? 0}
              draftKey={draftKey}
              initialValue={draft?.text ?? ""}
              autoFocus={!!draft}
              collapsible
              shortcut="M"
              idleHint={
                <>
                  {hasStoredDraft ? (
                    <span className="rounded bg-amber-100 px-1 text-2xs font-semibold leading-4 text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                      Draft kept
                    </span>
                  ) : null}
                  <ComposerCapabilities templates />
                </>
              }
              headerContent={
                <div className="flex min-w-0 items-center gap-1.5 text-2xs text-muted-foreground">
                  <span className="shrink-0 rounded bg-info/10 px-1.5 py-px font-semibold text-info">Reply to thread</span>
                  <span className="min-w-0 truncate">{location}</span>
                  <span className="ml-auto"><ComposerCapabilities templates /></span>
                </div>
              }
              placeholder={item.author ? `Reply to ${item.author}…` : "Reply…"}
              shortcutButtons
              compactShortcut={!wide}
              submitLabel="Reply + Done"
              busy={busy}
              mentionSearch={mentionSearch}
              imageTarget={item.repositoryId && item.webUrl?.includes("/_git/") ? {
                organizationId: item.organizationId,
                projectId: item.projectId,
                pr: { repositoryId: item.repositoryId, pullRequestId: item.subjectId },
              } : undefined}
              onSubmit={onReply}
              onSecondarySubmit={onReplyOnly}
              secondarySubmitLabel="Reply only"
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
 * the author's id is known). The quote is shown in a separate bar above the
 * textarea and prepended on submit so the input stays spacious.
 */
export function workItemReplyDraft(comment: WorkItemComment): {
  text: string;
  quote: string;
  mentions: SelectedMention[];
} {
  const plain =
    new DOMParser().parseFromString(comment.text ?? "", "text/html").body.textContent ?? "";
  const line = plain.replace(/\s+/g, " ").trim();
  const quote = line.length > 120 ? `${line.slice(0, 119)}…` : line;
  const name = comment.createdBy;
  return {
    text: name ? `@${name} ` : "",
    quote,
    mentions:
      name && comment.createdById
        ? [{ id: comment.createdById, displayName: name, uniqueName: comment.createdByUniqueName ?? null }]
        : [],
  };
}

/** A work item's discussion, oldest comment first as in a pull request thread. */
export function WorkItemPanel({
  item, tab, wide, workItem, loading, busy, readOnly, mentionSearch, resolveImageSource, referencesOf, onComment, onCommentOnly, onLeave, draft, error, notes,
}: ConversationProps & {
  workItem: WorkItemPreview | null;
  onComment: (markdown: string) => Promise<void>;
  /** Posts the comment while leaving the Inbox item open. */
  onCommentOnly: (markdown: string) => Promise<void>;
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
    return <StoredPanel item={item} tab={tab} note={loading ? "Loading the discussion…" : undefined} error={error} notes={notes} />;
  }
  // The service lists the newest first.
  const comments = [...workItem.comments].reverse();
  const fresh = newCommentIds(comments, item, tab);
  const replyDraft = replyTo ? workItemReplyDraft(replyTo.comment) : null;
  const draftKey = replyTo ? undefined : inboxDraftKey(item);
  const hasStoredDraft = draftKey ? !!loadCommentDraft(draftKey) : false;
  const withQuote = (markdown: string) =>
    replyDraft?.quote ? `> ${replyDraft.quote}\n\n${markdown}` : markdown;

  const messages = comments.map((comment): InboxMessage => ({
    id: comment.id,
    author: comment.createdBy,
    date: comment.createdDate,
    isNew: fresh.has(comment.id),
    after: referencesOf(comment.id),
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
      {notes}
      <ReplyArea error={error}>
        {readOnly ? READ_ONLY : (
          <div ref={composerRef} data-inbox-composer="true">
            <CommentComposer
              key={`${replyTo?.key ?? 0}:${draft?.key ?? 0}`}
              draftKey={draftKey}
              autoFocus={!!replyTo || !!draft}
              collapsible={!replyTo}
              shortcut="M"
              idleHint={
                <>
                  {hasStoredDraft ? (
                    <span className="rounded bg-amber-100 px-1 text-2xs font-semibold leading-4 text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                      Draft kept
                    </span>
                  ) : null}
                  <ComposerCapabilities templates={false} />
                </>
              }
              headerContent={
                replyTo && replyDraft ? (
                  <div className="flex min-w-0 items-center gap-1.5 rounded border-l-2 border-l-primary bg-muted/50 px-2 py-1 text-2xs">
                    <span className="shrink-0 font-semibold text-info">
                      Replying to {replyTo.comment.createdBy ?? "Unknown"}
                    </span>
                    {replyDraft.quote ? (
                      <span className="min-w-0 flex-1 truncate text-muted-foreground" title={replyDraft.quote}>
                        “{replyDraft.quote}”
                      </span>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      className="ml-auto shrink-0 rounded px-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="flex min-w-0 items-center gap-1.5 text-2xs text-muted-foreground">
                    <span className="shrink-0 rounded bg-primary/10 px-1.5 py-px font-semibold text-link">
                      Comment on #{item.subjectId}
                    </span>
                    <span className="ml-auto"><ComposerCapabilities templates={false} /></span>
                  </div>
                )
              }
              shortcutButtons
              compactShortcut={!wide}
              placeholder={replyTo ? "Reply…" : "Comment…"}
              submitLabel={replyTo ? "Reply + Done" : "Comment + Done"}
              initialValue={replyDraft ? replyDraft.text : (draft?.text ?? "")}
              initialMentions={replyDraft ? replyDraft.mentions : undefined}
              busy={busy}
              mentionSearch={mentionSearch}
              imageTarget={{ organizationId: item.organizationId, projectId: item.projectId }}
              templates={false}
              onSubmit={(markdown) => onComment(withQuote(markdown))}
              onSecondarySubmit={(markdown) => onCommentOnly(withQuote(markdown))}
              secondarySubmitLabel={replyTo ? "Reply only" : "Post only"}
              onSubmitted={() => setReplyTo(null)}
              onEscape={onLeave}
            />
          </div>
        )}
      </ReplyArea>
    </>
  );
}
