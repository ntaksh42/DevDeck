import { useEffect, useRef, useState } from "react";
import type { MentionSearch } from "./prMentionSearch";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { type PrThread } from "@/lib/azdoCommands";
import { focusPrimaryPreview, formatDate, formatRelativeDate } from "@/lib/utils";
import { ConfirmDialog, useConfirm } from "@/components/ConfirmDialog";
import { MarkdownView } from "@/lib/markdown";
import { useMentionIdentityNames } from "@/lib/useMentionIdentityNames";
import type { CommentImageTarget } from "@/lib/commands/commentImages";
import { PrCodeSnippet } from "./PrCodeSnippet";
import { CommentComposer } from "./CommentComposer";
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

/**
 * Active/Resolved status dropdown (Azure DevOps "Active ▾" style). Only two
 * options exist because `setPullRequestThreadStatus` only accepts
 * "active" | "closed" — do not add more statuses here without backend support.
 * Keyboard: opens focused on the first option, arrows move, Enter/Space
 * activate the focused option (native button behavior), Escape closes and
 * returns focus to the trigger.
 */
function ThreadStatusDropdown({
  resolved,
  busy,
  onSetResolved,
}: {
  resolved: boolean;
  busy: boolean;
  onSetResolved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  return (
    <div className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={busy}
        onClick={() => setOpen((value) => !value)}
        className={`inline-flex shrink-0 items-center gap-0.5 rounded border px-1.5 py-px text-2xs font-medium disabled:opacity-50 ${
          resolved
            ? "border-border bg-muted text-muted-foreground"
            : "border-warning/30 bg-warning/10 text-warning"
        }`}
      >
        {resolved ? "Resolved" : "Active"}
        <ChevronDown className="h-2.5 w-2.5" aria-hidden="true" />
      </button>
      {open ? (
        <ThreadStatusPopup
          resolved={resolved}
          triggerRef={triggerRef}
          onClose={close}
          onSelect={(next) => {
            close();
            if (next !== resolved) onSetResolved();
          }}
        />
      ) : null}
    </div>
  );
}

function ThreadStatusPopup({
  resolved,
  triggerRef,
  onClose,
  onSelect,
}: {
  resolved: boolean;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onSelect: (resolved: boolean) => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);

  // Focus the first option on open so the whole flow is keyboard-driven.
  useEffect(() => {
    menuRef.current?.querySelector<HTMLElement>('[data-status-item="true"]')?.focus();
  }, []);

  useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      const target = e.target as Node;
      if (menuRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      onClose();
    }
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [onClose, triggerRef]);

  // Capture-phase guard so no keystroke reaches whatever grid sits behind the
  // popup, matching PrOverflowMenu/SnoozeMenu.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (menuRef.current?.contains(e.target as Node)) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        moveFocus(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        moveFocus(-1);
      }
    }
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose]);

  function moveFocus(delta: number) {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[data-status-item="true"]') ?? [],
    );
    if (items.length === 0) return;
    const active = document.activeElement as HTMLElement | null;
    const current = active ? items.indexOf(active) : -1;
    const next = (current + delta + items.length) % items.length;
    items[next]?.focus();
  }

  function handleMenuKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      moveFocus(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      moveFocus(-1);
    } else if (e.key === "Enter" || e.key === " ") {
      // Let the focused option's own click fire; just keep it off the grid.
      e.stopPropagation();
    }
  }

  const rect = triggerRef.current?.getBoundingClientRect() ?? null;
  const top = rect ? Math.min(rect.bottom + 2, window.innerHeight - 90) : 40;
  const left = rect ? Math.min(rect.left, window.innerWidth - 130) : 8;

  return (
    <div
      ref={menuRef}
      role="listbox"
      aria-label="Thread status"
      onKeyDown={handleMenuKeyDown}
      className="fixed z-50 w-28 rounded-md border border-border bg-popover p-1 shadow-lg"
      style={{ top, left }}
    >
      {([false, true] as const).map((isResolved) => {
        const selected = isResolved === resolved;
        return (
          <button
            key={String(isResolved)}
            type="button"
            role="option"
            aria-selected={selected}
            data-status-item="true"
            onClick={() => onSelect(isResolved)}
            className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-xs hover:bg-secondary focus:outline-none focus:ring-1 focus:ring-ring focus:bg-secondary ${
              selected ? "font-medium" : ""
            }`}
          >
            {isResolved ? "Resolved" : "Active"}
            {selected ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Shared thread card used by the Review tab and the inline diff view.
 * Replies go through CommentComposer (plain-text editor with mentions), which
 * keeps the draft when a post fails.
 */
export function PrThreadCard({
  thread,
  busy,
  showFilePath = true,
  showReply = true,
  onReply,
  onToggleStatus,
  onEditComment,
  onDeleteComment,
  mentionSearch,
  resolveImageSource,
  imageTarget,
  baseUrl,
  organizationId,
  codeContext,
}: {
  thread: PrThread;
  busy: boolean;
  showFilePath?: boolean;
  showReply?: boolean;
  onReply: (content: string) => Promise<void>;
  onToggleStatus: () => void;
  onEditComment?: (commentId: number, content: string) => Promise<void>;
  onDeleteComment?: (commentId: number) => Promise<void>;
  mentionSearch?: MentionSearch;
  imageTarget?: CommentImageTarget;
  resolveImageSource?: (url: string) => Promise<string | null>;
  baseUrl?: string | null;
  organizationId?: string;
  codeContext?: {
    organizationId: string;
    projectId: string;
    repositoryId: string;
    pullRequestId: number;
  };
}) {
  const mentionDisplayNames = useMentionIdentityNames(
    organizationId,
    thread.comments.map((comment) => comment.content),
  );
  const [replying, setReplying] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [collapsed, setCollapsed] = useState(thread.isResolved);
  useEffect(() => {
    setCollapsed(thread.isResolved);
  }, [thread.isResolved]);
  const { confirm, dialogProps } = useConfirm();
  const resolved = thread.isResolved;
  const visibleComments = thread.comments.filter((comment) => !comment.isSystem);
  const firstComment = visibleComments[0];
  const filePath = showFilePath && thread.filePath ? thread.filePath : null;
  const threadLine = thread.rightLine ?? thread.leftLine;
  const onNewSide = thread.rightLine != null;
  const replyTarget = thread.filePath ? `${thread.filePath.split("/").pop()}${threadLine != null ? ":" + threadLine : ""}`
    : firstComment?.author ?? `Thread #${thread.id}`;
  const firstAuthorInHeader = !filePath && !collapsed;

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
      className={`rounded-md border px-2 py-1.5 ${
        resolved
          ? "border-border bg-muted/60"
          : "border-border border-l-[3px] border-l-warning bg-card"
      }`}
    >
      <div className="group/comment flex min-w-0 items-center gap-1.5 text-xs">
        {filePath ? (
          <span
            className="min-w-0 shrink truncate font-mono text-2xs text-muted-foreground"
            title={`${filePath}${threadLine ? `:${threadLine}` : ""}`}
          >
            {/* Folded to one line, the file name leaves room for the comment. */}
            {collapsed ? filePath.split("/").pop() : filePath}
            {threadLine ? `:${threadLine}` : ""}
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
          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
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
          <ThreadStatusDropdown resolved={resolved} busy={busy} onSetResolved={onToggleStatus} />
        </div>
      </div>
      {collapsed ? null : (
        <>
          {codeContext && filePath && threadLine != null ? (
            <div className="mt-1">
              <PrCodeSnippet {...codeContext} filePath={filePath} line={threadLine} onNewSide={onNewSide} />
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
                        focusPrimaryPreview();
                      }}
                      onSubmitted={() => {
                        setEditingId(null);
                        focusPrimaryPreview();
                      }}
                    />
                  </div>
                ) : (
                  <div className="pl-[26px]">
                    <MarkdownView
                      text={comment.content ?? ""}
                      className="rounded bg-blue-50 px-2 py-px text-sm text-blue-950 dark:bg-blue-950/60 dark:text-blue-100 [&_blockquote]:rounded-r [&_blockquote]:border-primary/50 [&_blockquote]:bg-primary/[0.07] [&_blockquote]:py-1 [&_blockquote]:pr-2"
                      resolveImageSource={resolveImageSource}
                      baseUrl={baseUrl}
                      mentionDisplayNames={mentionDisplayNames}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="mt-1" data-thread-reply-area="true">
            {replying ? (
              <CommentComposer
                destination={{ scope: "スレッドに返信", detail: replyTarget }}
                placeholder="Reply…"
                submitLabel="Reply"
                autoFocus
                busy={busy}
                mentionSearch={mentionSearch}
                imageTarget={imageTarget}
                onSubmit={onReply}
                onCancel={() => {
                  setReplying(false);
                  focusPrimaryPreview();
                }}
                onSubmitted={() => {
                  setReplying(false);
                  focusPrimaryPreview();
                }}
              />
            ) : (
              <div className="flex items-center gap-3">
                {showReply ? (
                  <button
                    type="button"
                    data-thread-reply="true"
                    onClick={() => setReplying(true)}
                    aria-label="Reply"
                    className="flex h-7 min-w-0 flex-1 items-center rounded border border-input bg-background px-2 text-left text-xs text-muted-foreground hover:border-ring focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    <span className="truncate">スレッドに返信…</span><kbd aria-hidden="true" className="ml-auto pl-2 font-mono text-2xs">Shift+M</kbd>
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={busy}
                  onClick={onToggleStatus}
                  className="rounded text-xs text-muted-foreground hover:text-foreground hover:underline focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
                >
                  {resolved ? "Reactivate" : "Resolve"}
                </button>
              </div>
            )}
          </div>
        </>
      )}
      {dialogProps ? <ConfirmDialog {...dialogProps} /> : null}
    </div>
  );
}
