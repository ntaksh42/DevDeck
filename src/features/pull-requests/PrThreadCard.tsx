import { Fragment, useEffect, useState, type ReactNode } from "react";
import type { MentionSearch } from "./prMentionSearch";
import { Check, ChevronDown, ChevronRight, ExternalLink, FileCode, ThumbsUp } from "lucide-react";
import { openExternalUrl } from "@/lib/openExternal";
import { NOTICE_TOAST_MS, pushToast } from "@/lib/toast";
import { ThreadStatusDropdown } from "./PrThreadStatusDropdown";
import { type PrThread, type PrThreadStatus } from "@/lib/azdoCommands";
import { focusPrimaryPreview, formatDate, formatRelativeDate } from "@/lib/utils";
import { ConfirmDialog, useConfirm } from "@/components/ConfirmDialog";
import { MarkdownView } from "@/lib/markdown";
import { useMentionIdentityNames } from "@/lib/useMentionIdentityNames";
import type { CommentImageTarget } from "@/lib/commands/commentImages";
import { PrCodeSnippet } from "./PrCodeSnippet";
import { CommentComposer } from "./CommentComposer";
import { splitSuggestions } from "./suggestions";
import { CreateWorkItemFromThread, ThreadMoreMenu, type ThreadWorkItemTarget } from "./CreateWorkItemFromThread";
import { markdownMentionsToEditable } from "@/features/work-items/mentionEditDraft";

function editDraftProps(
  content: string | null | undefined,
  names: ReadonlyMap<string, string>,
) {
  const draft = markdownMentionsToEditable(content ?? "", names);
  return { initialValue: draft.text, initialMentions: draft.mentions };
}

const AVATAR_PALETTE = [
  "bg-info/10 text-info",
  "bg-success/10 text-success",
  "bg-warning/10 text-warning",
  "bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300",
  "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300",
  "bg-teal-100 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300",
];

function authorInitials(name: string | null | undefined): string {
  const normalized = name?.trim();
  if (!normalized) return "?";
  const parts = normalized.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  return [...normalized].slice(0, 2).join("").toUpperCase();
}

/** Initials avatar; background color is picked from a small fixed palette by
 * hashing the author's name, so the same person always gets the same color. */
export function CommentAvatar({ name }: { name: string | null | undefined }) {
  let hash = 0;
  for (const char of name ?? "?") hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  const colorClass = AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-2xs font-semibold ${colorClass}`}
    >
      {authorInitials(name)}
    </span>
  );
}

/** Azure DevOps opens the PR with this thread scrolled into view and highlighted. */
export function threadWebUrl(baseUrl: string | null | undefined, threadId: number): string | null {
  if (!baseUrl || !/\/pullrequest\/\d+/.test(baseUrl)) return null;
  try {
    const url = new URL(baseUrl);
    url.searchParams.set("_a", "overview");
    url.searchParams.set("discussionId", String(threadId));
    return url.toString();
  } catch {
    return null;
  }
}

const HEADER_BUTTON =
  "inline-flex h-6 items-center gap-1 rounded border border-border bg-field px-2 text-xs text-muted-foreground hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50";

/**
 * Shared thread card used by the Review tab and the inline diff view.
 * Replies go through CommentComposer (plain-text editor with mentions), which
 * keeps the draft when a post fails.
 */
export function PrThreadCard({
  thread,
  busy,
  showFilePath = true,
  showReply: withReply = true,
  showFooterToggle = true,
  onReply,
  onToggleStatus,
  onSetStatus,
  onToggleLike,
  onEditComment,
  onDeleteComment,
  mentionSearch,
  resolveImageSource,
  imageTarget,
  baseUrl,
  organizationId,
  codeContext,
  reviewNavigation = false,
  replyRequest,
  onReplyRequestHandled,
  folded = false,
  compact = false,
  onReturnFocus = focusPrimaryPreview,
  draftKey,
  renderSuggestion,
  workItemTarget,
}: {
  thread: PrThread;
  busy: boolean;
  showFilePath?: boolean;
  showReply?: boolean;
  /** Hide the footer Resolve/Reactivate button when the host already renders a primary Resolve bar (e.g. Inbox). */
  showFooterToggle?: boolean;
  reviewNavigation?: boolean;
  onReply: (content: string) => Promise<void>;
  onToggleStatus: () => void;
  onSetStatus?: (status: PrThreadStatus) => void;
  onToggleLike?: (commentId: number, liked: boolean) => void;
  onEditComment?: (commentId: number, content: string) => Promise<void>;
  onDeleteComment?: (commentId: number) => Promise<void>;
  mentionSearch?: MentionSearch;
  imageTarget?: CommentImageTarget;
  resolveImageSource?: (url: string) => Promise<string | null>;
  baseUrl?: string | null;
  organizationId?: string;
  /** Where focus goes when a reply or edit box closes. */
  onReturnFocus?: () => void;
  codeContext?: {
    organizationId: string;
    projectId: string;
    repositoryId: string;
    pullRequestId: number;
  };
  /** Incrementing signal that expands this thread and focuses its reply box. */
  replyRequest?: number;
  /** Called once a request has opened the reply box, so a card drawn again does not reopen it. */
  onReplyRequestHandled?: (request: number) => void;
  /** Tighter card for the diff: a lone open comment carries Reply and Resolve in its header. */
  compact?: boolean;
  /** Show the thread on one line; each card can still be opened. */
  folded?: boolean;
  /** Keeps an unsent reply under this name (see CommentComposer). */
  draftKey?: string;
  /** Draws a ```suggestion block; without it the block shows as code. */
  renderSuggestion?: (code: string | null) => ReactNode;
  /** When set, shows `⋯` → Create work item to turn the thread into a follow-up work item. */
  workItemTarget?: ThreadWorkItemTarget;
}) {
  // GitHub conversation comments have negative IDs. They are single comments, not threads.
  const showReply = withReply && thread.id > 0;
  const mentionDisplayNames = useMentionIdentityNames(
    organizationId,
    thread.comments.map((comment) => comment.content),
  );
  const [replying, setReplying] = useState(false);
  const [creatingWorkItem, setCreatingWorkItem] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [collapsed, setCollapsed] = useState(thread.isResolved || folded);
  // A card being written in stays open, or folding would drop the text.
  const writing = replying || editingId != null;
  useEffect(() => {
    setCollapsed(!writing && (thread.isResolved || folded));
  }, [thread.isResolved]);
  useEffect(() => {
    setCollapsed(!writing && (thread.isResolved || folded));
  }, [folded, folded && writing]);
  useEffect(() => {
    if (replyRequest && thread.id > 0) {
      setCollapsed(false);
      setReplying(true);
      onReplyRequestHandled?.(replyRequest);
    }
  }, [replyRequest, onReplyRequestHandled, thread.id]);
  const { confirm, dialogProps } = useConfirm();
  const resolved = thread.isResolved;
  const visibleComments = thread.comments.filter((comment) => !comment.isSystem);
  const firstComment = visibleComments[0];
  const filePath = showFilePath && thread.filePath ? thread.filePath : null;
  const threadLine = thread.rightLine ?? thread.leftLine;
  const threadLineEnd = thread.rightLine != null ? thread.rightLineEnd : thread.leftLineEnd;
  const lineRangeText =
    threadLine != null
      ? threadLineEnd != null && threadLineEnd > threadLine
        ? `L${threadLine}–${threadLineEnd}`
        : `L${threadLine}`
      : null;
  const onNewSide = thread.rightLine != null;
  const replyTarget = thread.filePath ? `${thread.filePath.split("/").pop()}${threadLine != null ? ":" + threadLine : ""}`
    : firstComment?.author ?? `Thread #${thread.id}`;
  const firstAuthorInHeader = !filePath && !collapsed;
  const threadUrl = threadWebUrl(baseUrl, thread.id);
  // A lone open comment takes Reply and Resolve into its header instead of a row of their own.
  const headerActions = compact && !collapsed && !writing && !resolved && showReply && visibleComments.length === 1;

  function commentHeader(comment: PrThread["comments"][number], inThreadHeader = false) {
    return (
      <>
        <CommentAvatar name={comment.author} />
        <span className="truncate font-medium text-foreground">{comment.author ?? "Unknown"}</span>
        {comment.publishedDate ? (
          <span
            className="shrink-0 text-2xs text-muted-foreground"
            title={formatDate(comment.publishedDate)}
          >
            {formatRelativeDate(comment.publishedDate)}
          </span>
        ) : null}
        {onToggleLike ? (
          <button
            type="button"
            disabled={busy}
            aria-pressed={comment.isLikedByMe}
            aria-label={comment.isLikedByMe ? "Unlike comment" : "Like comment"}
            title={comment.isLikedByMe ? "Unlike" : "Like"}
            onClick={() => onToggleLike(comment.id, !comment.isLikedByMe)}
            className={`inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-px text-2xs transition-colors disabled:opacity-50 ${
              comment.isLikedByMe
                ? "bg-primary/15 font-medium text-link"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground"
            }`}
          >
            <ThumbsUp className="h-2.5 w-2.5" aria-hidden="true" />
            {comment.likesCount > 0 ? <span className="tabular-nums">{comment.likesCount}</span> : null}
          </button>
        ) : null}
        {comment.isMine && editingId !== comment.id && (onEditComment || onDeleteComment) ? (
          <span
            className={`${inThreadHeader ? "" : "ml-auto "}flex items-center gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover/comment:opacity-100`}
          >
            {onEditComment ? (
              <button
                type="button"
                onClick={() => setEditingId(comment.id)}
                className="rounded px-1 py-px text-2xs text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                Edit
              </button>
            ) : null}
            {onDeleteComment ? (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  confirm({
                    title: "Delete comment",
                    message: "Delete this comment?",
                    confirmLabel: "Delete",
                    destructive: true,
                    onConfirm: () => void onDeleteComment(comment.id),
                  })
                }
                className="rounded px-1 py-px text-2xs text-muted-foreground hover:bg-secondary hover:text-destructive disabled:opacity-50"
              >
                Delete
              </button>
            ) : null}
          </span>
        ) : null}
      </>
    );
  }

  return (
    <div
      data-unresolved-thread={reviewNavigation && !resolved && showReply || undefined}
      className={`rounded-md border px-2 ${compact ? "py-0.5" : "py-1.5"} ${
        resolved
          ? "border-border bg-muted/60"
          : showFilePath
            ? "border-border border-l-[3px] border-l-warning bg-card"
            : "border-input border-l-[3px] border-l-primary/70 bg-muted"
      }`}
    >
      {/* In a narrow half of the split view the buttons go to a line of their own instead of out of the card. */}
      <div className={`group/comment flex min-w-0 items-center gap-1.5 text-xs ${headerActions ? "flex-wrap" : ""}`}>
        {filePath ? (
          <span
            className="flex min-w-0 shrink items-center gap-1 font-mono text-2xs"
            title={`${filePath}${threadLine ? `:${threadLine}` : ""}`}
          >
            <FileCode className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
            {/* Folded to one line, only the file name leaves room for the comment. */}
            {collapsed ? null : (
              <span className="min-w-0 truncate text-muted-foreground">{filePath.slice(0, filePath.lastIndexOf("/") + 1)}</span>
            )}
            <span className="shrink-0 font-semibold text-foreground">{filePath.split("/").pop()}</span>
            {lineRangeText ? (
              <span className="shrink-0 rounded bg-warning/15 px-1 font-semibold text-warning">
                {lineRangeText}{onNewSide ? "" : " (removed)"}
              </span>
            ) : null}
          </span>
        ) : null}
        {collapsed ? (
          <>
            <CommentAvatar name={firstComment?.author} />
            <span className="shrink-0 font-medium text-foreground">
              {firstComment?.author ?? "Unknown"}
            </span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {firstComment?.content ?? ""}
            </span>
            {visibleComments.length > 1 ? (
              <span
                className="shrink-0 text-2xs text-muted-foreground"
                title={`${visibleComments.length} comments`}
              >
                {visibleComments.length}
              </span>
            ) : null}
          </>
        ) : firstAuthorInHeader && firstComment ? (
          commentHeader(firstComment, true)
        ) : null}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {headerActions ? (
            <span data-thread-reply-area="true" className="flex items-center gap-1">
              <button type="button" data-thread-reply="true" aria-label="Reply" onClick={() => setReplying(true)} className={HEADER_BUTTON}>
                Reply <kbd aria-hidden="true" className="font-mono text-2xs">R</kbd>
              </button>
              <button
                type="button"
                disabled={busy}
                title="Resolve thread (Shift+R)"
                // The button goes away with the open state, so hand the focus back first.
                onClick={() => { onToggleStatus(); onReturnFocus(); }}
                className={HEADER_BUTTON}
              >
                <Check className="h-3 w-3" aria-hidden="true" /> Resolve
              </button>
            </span>
          ) : null}
          {threadUrl ? (
            <button
              type="button"
              onClick={() =>
                void openExternalUrl(threadUrl).catch(() => {
                  const write = navigator.clipboard?.writeText(threadUrl);
                  if (!write) {
                    pushToast(`Could not open the thread link: ${threadUrl}`, undefined, NOTICE_TOAST_MS);
                    onReturnFocus();
                    return;
                  }
                  void write.then(
                    () => pushToast("Could not open the thread link. Link copied to clipboard.", undefined, NOTICE_TOAST_MS),
                    () => pushToast(`Could not open the thread link: ${threadUrl}`, undefined, NOTICE_TOAST_MS),
                  ).finally(onReturnFocus);
                })
              }
              aria-label="Open thread in Azure DevOps"
              title="Open thread in Azure DevOps"
              className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            >
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            data-thread-toggle="true"
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Expand thread" : "Collapse thread"}
            className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
          >
            {collapsed ? (
              <ChevronRight className="h-3 w-3" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            )}
          </button>
          {/* Threads without a status are still user discussions; default them to
              active so the dropdown stays available (issue #434). */}
          <ThreadStatusDropdown
            status={thread.status}
            resolved={resolved}
            busy={busy}
            onSetResolved={onToggleStatus}
            onSelectStatus={onSetStatus}
          />
          {workItemTarget ? <ThreadMoreMenu readOnly={workItemTarget.readOnly} onCreateWorkItem={() => { setCollapsed(false); setCreatingWorkItem(true); }} onClosed={onReturnFocus} /> : null}
        </div>
      </div>
      {collapsed ? null : (
        <>
          {codeContext && filePath && threadLine != null ? (
            <div className="mt-1">
              <PrCodeSnippet {...codeContext} filePath={filePath} line={threadLine} onNewSide={onNewSide} showHeader={false} compact />
            </div>
          ) : null}
          <div className={`space-y-1.5 ${firstAuthorInHeader ? "" : "mt-1"}`}>
            {visibleComments.map((comment, index) => (
              <div key={comment.id} className="group/comment text-xs">
                {firstAuthorInHeader && index === 0 ? null : (
                  <div className="flex min-w-0 items-center gap-1.5">{commentHeader(comment)}</div>
                )}
                {editingId === comment.id && onEditComment ? (
                  <div className="mt-1 pl-[26px]">
                    <CommentComposer
                      placeholder="Edit comment…"
                      submitLabel="Save"
                      // Show existing mentions as @Name; they turn back into
                      // @<guid> on save.
                      {...editDraftProps(comment.content, mentionDisplayNames)}
                      autoFocus
                      busy={busy}
                      mentionSearch={mentionSearch}
                imageTarget={imageTarget}
                      onSubmit={(content) => onEditComment(comment.id, content)}
                      onCancel={() => {
                        setEditingId(null);
                        onReturnFocus();
                      }}
                      onSubmitted={(movedOn) => {
                        setEditingId(null);
                        if (!movedOn) onReturnFocus();
                      }}
                    />
                  </div>
                ) : (
                  <div className="pl-[26px]">
                    {splitSuggestions(comment.content ?? "", !!renderSuggestion).map((part, at) => part.kind === "suggestion" ? <Fragment key={at}>{renderSuggestion?.(part.text)}</Fragment> : <MarkdownView
                      key={at}
                      text={part.text}
                      className={`text-sm ${showFilePath
                        ? "rounded bg-blue-50 px-2 py-px text-blue-950 dark:bg-blue-950/60 dark:text-blue-100"
                        : "py-px text-foreground"
                      } [&_blockquote]:rounded-r [&_blockquote]:border-primary/50 [&_blockquote]:bg-primary/[0.07] [&_blockquote]:py-1 [&_blockquote]:pr-2`}
                      resolveImageSource={resolveImageSource}
                      baseUrl={baseUrl}
                      mentionDisplayNames={mentionDisplayNames}
                    />)}
                  </div>
                )}
              </div>
            ))}
          </div>
          {!headerActions && (showReply || showFooterToggle) ? (
          <div className="mt-1" data-thread-reply-area="true">
            {replying ? (
              <CommentComposer
                destination={{ scope: "Reply to thread", detail: replyTarget }}
                draftKey={draftKey}
                placeholder="Reply…"
                submitLabel="Reply"
                autoFocus
                busy={busy}
                mentionSearch={mentionSearch}
                imageTarget={imageTarget}
                onSubmit={onReply}
                escapeToGrid={reviewNavigation}
                onCancel={() => {
                  setReplying(false);
                  onReturnFocus();
                }}
                onSubmitted={(movedOn) => {
                  setReplying(false);
                  if (!movedOn) onReturnFocus();
                }}
              />
            ) : (
              <div className="flex items-center gap-1.5">
                {showReply ? (
                  <button
                    type="button"
                    data-thread-reply="true"
                    onClick={() => setReplying(true)}
                    aria-label="Reply"
                    className={`flex h-7 min-w-0 flex-1 items-center rounded border px-2 text-left text-xs text-muted-foreground hover:border-ring focus:outline-none focus:ring-2 focus:ring-ring border-input bg-field`}
                  >
                    <span className="truncate">Reply to thread…</span><kbd aria-hidden="true" className="ml-auto pl-2 font-mono text-2xs">{showFilePath ? (resolved ? "" : "Shift+M") : "R"}</kbd>
                  </button>
                ) : withReply ? <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">GitHub has no replies to conversation comments</span> : null}
                {showFooterToggle ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onToggleStatus}
                  title={showFilePath ? undefined : `${resolved ? "Reactivate" : "Resolve"} thread (Shift+R)`}
                  className={`inline-flex h-7 shrink-0 items-center gap-1 rounded border px-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50 ${resolved
                    ? "border-border bg-field text-muted-foreground hover:text-foreground"
                    : showFilePath
                      ? "border-success/40 bg-success/10 text-success hover:bg-success/20"
                      : "border-border text-foreground hover:border-success/40 hover:bg-success/10 hover:text-success"}`}
                >
                  {resolved ? null : <Check className="h-3 w-3" aria-hidden="true" />}
                  {resolved ? "Reactivate" : "Resolve"}
                </button>
                ) : null}
              </div>
            )}
          </div>
          ) : null}
        </>
      )}
      {creatingWorkItem && workItemTarget ? <CreateWorkItemFromThread target={workItemTarget} thread={thread} baseUrl={baseUrl} onReply={onReply} onDone={() => { setCreatingWorkItem(false); onReturnFocus(); }} /> : null}
      {dialogProps ? <ConfirmDialog {...dialogProps} /> : null}
    </div>
  );
}
