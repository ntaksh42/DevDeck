import { useState, type ReactNode } from "react";
import { CommentAvatar } from "@/features/pull-requests/PrThreadCard";
import { formatDate, formatRelativeDate } from "@/lib/utils";
import { InboxSnippet } from "./InboxSnippet";
import type { InboxEntry, InboxTab } from "./inboxPresentation";

export type InboxMessage = {
  id: number;
  author: string | null;
  date: string | null;
  /** Arrived since the item was last handled. */
  isNew: boolean;
  body: ReactNode;
  /** E.g. the Reply button of a work item comment. */
  action?: ReactNode;
  /** Shown under the comment. */
  after?: ReactNode;
};

/** Comments always shown at the end of a long conversation. */
const RECENT = 3;

/**
 * The comments (oldest first) that brought an open item here: the one it
 * points at and the ones before it that were still waiting.
 */
export function newCommentIds(comments: { id: number }[], item: InboxEntry, tab: InboxTab): Set<number> {
  const last = comments.findIndex((comment) => comment.id === item.commentId);
  if (tab !== "open" || last < 0) return new Set();
  return new Set(comments.slice(Math.max(0, last + 1 - Math.max(1, item.hitCount)), last + 1).map((comment) => comment.id));
}

/**
 * The comment as the sync stored it. It is readable before the conversation
 * loads, and stands in when the loaded conversation does not have it (yet).
 */
export function storedMessage(item: InboxEntry, tab: InboxTab): InboxMessage | null {
  if (!item.snippet) return null;
  return {
    id: item.commentId,
    author: item.author,
    date: item.detectedAt,
    isNew: tab === "open",
    body: <p className="break-words"><InboxSnippet text={item.snippet} /></p>,
  };
}

/** How many messages to fold, starting after the first one kept, or 0. */
function foldedCount(messages: InboxMessage[], keepFirst: boolean): number {
  const firstNew = messages.findIndex((message) => message.isNew);
  // The message before the first new one is what it answers.
  const recentFrom = Math.min(messages.length - RECENT, firstNew < 0 ? messages.length : firstNew - 1);
  const count = recentFrom - (keepFirst ? 1 : 0);
  return count >= 2 ? count : 0;
}

/** A conversation, oldest first. Older messages of a long one are folded. */
export function InboxMessages({ messages, keepFirst, note }: {
  messages: InboxMessage[];
  /** A thread's first comment says what it is about, so it is not folded. */
  keepFirst: boolean;
  /** A line above the messages: loading, resolved. */
  note?: ReactNode;
}) {
  const [showAll, setShowAll] = useState(false);
  const folded = showAll ? 0 : foldedCount(messages, keepFirst);
  const head = keepFirst && folded > 0 ? 1 : 0;
  return (
    <div className="divide-y divide-border">
      {note ? <p className="bg-muted/40 px-3 py-1 text-2xs text-muted-foreground">{note}</p> : null}
      {messages.slice(0, head).map((message) => <Message key={message.id} message={message} />)}
      {folded > 0 ? (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="block w-full bg-muted/40 px-3 py-1 text-left text-2xs text-link hover:underline focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
        >
          Show {folded} earlier comments
        </button>
      ) : null}
      {messages.slice(head + folded).map((message) => <Message key={message.id} message={message} />)}
      {messages.length === 0 && !note ? <p className="px-3 py-2 text-xs text-muted-foreground">No comments yet.</p> : null}
    </div>
  );
}

function Message({ message }: { message: InboxMessage }) {
  return (
    <article aria-label={`Comment by ${message.author ?? "Unknown"}`} className={`px-3 py-2 ${message.isNew ? "bg-info/[0.06]" : ""}`}>
      <div className="flex items-center gap-2 text-xs">
        <CommentAvatar name={message.author} />
        <span className="truncate font-semibold text-foreground">{message.author ?? "Unknown"}</span>
        {message.date ? (
          <span className="shrink-0 text-muted-foreground" title={formatDate(message.date)}>{formatRelativeDate(message.date)}</span>
        ) : null}
        {message.isNew ? <span className="shrink-0 rounded bg-primary px-1 text-2xs font-semibold text-primary-foreground">New</span> : null}
        {message.action ? <span className="ml-auto shrink-0">{message.action}</span> : null}
      </div>
      <div className="mt-0.5 pl-7 text-base leading-relaxed text-foreground">{message.body}</div>
      {message.after}
    </article>
  );
}
