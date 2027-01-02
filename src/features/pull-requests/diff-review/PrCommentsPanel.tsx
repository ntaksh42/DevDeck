import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { MessageSquare, X } from "lucide-react";
import { prLocator, type PrThread, type PullRequestReview, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { MarkdownView } from "@/lib/markdown";
import { useMentionIdentityNames } from "@/lib/useMentionIdentityNames";
import { fetchWorkItemImageCached } from "@/lib/workItemImageCache";
import { isImeComposing, isEditableTarget } from "@/lib/utils";
import type { CommentImageTarget } from "@/lib/commands/commentImages";
import { CommentComposer } from "../CommentComposer";
import { PrLinkedWorkItems } from "../PrLinkedWorkItems";
import type { MentionSearch } from "../prMentionSearch";
import type { usePrReviewActions } from "../usePrReviewActions";

type StatusFilter = "all" | "active" | "resolved";

/**
 * Right-hand panel inside the diff view showing the PR description, linked
 * work items, and PR-wide (filePath == null) comment threads with a composer.
 */
export function PrCommentsPanel({
  pr,
  review,
  threads,
  actions,
  mentionSearch,
  imageTarget,
  renderThread,
  onClose,
}: {
  pr: ReviewPullRequestSummary;
  review?: PullRequestReview;
  threads: PrThread[];
  actions: ReturnType<typeof usePrReviewActions>;
  mentionSearch?: MentionSearch;
  imageTarget?: CommentImageTarget;
  renderThread: (thread: PrThread, onReturnFocus?: () => void) => ReactNode;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const filterRef = useRef<HTMLInputElement>(null);
  const composerBoxRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const names = useMentionIdentityNames(pr.organizationId, [review?.description]);
  const resolveImage = useCallback(
    (url: string) => fetchWorkItemImageCached({ organizationId: pr.organizationId, url }),
    [pr.organizationId],
  );

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  const generalThreads = useMemo(
    () => threads.filter((thread) => !thread.filePath && thread.comments.some((comment) => !comment.isSystem)),
    [threads],
  );
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return generalThreads.filter((thread) => {
      if (status === "active" && thread.isResolved) return false;
      if (status === "resolved" && !thread.isResolved) return false;
      if (!term) return true;
      return thread.comments.some(
        (comment) =>
          (comment.content ?? "").toLowerCase().includes(term) ||
          (comment.author ?? "").toLowerCase().includes(term),
      );
    });
  }, [generalThreads, query, status]);

  function focusComposer() {
    const box = composerBoxRef.current;
    if (!box) return;
    const area = box.querySelector<HTMLTextAreaElement>("textarea");
    if (area) {
      area.focus();
      return;
    }
    const toggle = box.querySelector<HTMLButtonElement>("button");
    toggle?.click();
    window.setTimeout(() => box.querySelector<HTMLTextAreaElement>("textarea")?.focus(), 0);
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.altKey && isEditableTarget(event.target) && ["u", "w"].includes(event.key.toLowerCase())) {
      event.stopPropagation();
      return;
    }
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key.toLowerCase() === "m" && !isEditableTarget(event.target)) {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    event.stopPropagation();
    if (isImeComposing(event)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (isEditableTarget(event.target)) return;
    const lower = event.key.toLowerCase();
    if (event.shiftKey) return;
    if (lower === "f") {
      event.preventDefault();
      filterRef.current?.focus();
      filterRef.current?.select();
    } else if (lower === "m") {
      event.preventDefault();
      focusComposer();
    }
  }

  return (
    <aside
      ref={panelRef}
      aria-label="PR comments"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="ml-2 flex w-[clamp(20rem,34%,40rem)] shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-card text-xs shadow-pane outline-none focus-visible:ring-1 focus-visible:ring-ring"
    >
      <div className="flex items-center gap-2 border-b border-border bg-muted/50 px-2.5 py-2">
        <MessageSquare className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
        <strong className="truncate text-sm font-semibold">PR comments</strong>
        <span className="tabular-nums text-muted-foreground">{generalThreads.length}</span>
        <span className="flex-1" />
        <button
          type="button"
          onClick={onClose}
          aria-label="Close PR comments"
          title="Close (Esc)"
          className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-auto p-2.5">
        <section aria-label="Description" className="border-b border-border pb-2.5">
          <h3 className="mb-1 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">Description</h3>
          {review?.description ? (
            <MarkdownView
              text={review.description}
              className="text-xs text-foreground"
              resolveImageSource={resolveImage}
              baseUrl={pr.webUrl}
              mentionDisplayNames={names}
            />
          ) : (
            <p className="text-muted-foreground">No description.</p>
          )}
        </section>
        <PrLinkedWorkItems pr={pr} />
        <section aria-label="PR comments list" className="space-y-2">
          <div className="flex items-center gap-1.5">
            <input
              ref={filterRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter comments (F)"
              aria-label="Filter PR comments"
              className="h-7 min-w-0 flex-1 rounded-md border border-input bg-field px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value as StatusFilter)}
              aria-label="Comment status"
              className="h-7 rounded-md border border-input bg-field px-1.5 text-xs"
            >
              <option value="all">All</option>
              <option value="active">Active</option>
              <option value="resolved">Resolved</option>
            </select>
          </div>
          <div ref={composerBoxRef}>
            <CommentComposer
              placeholder="Add a comment on this PR…"
              submitLabel="Comment"
              collapsible
              draftKey={`pr-panel:${pr.organizationId}:${pr.repositoryId}:${pr.pullRequestId}`}
              mentionSearch={mentionSearch}
              imageTarget={imageTarget}
              onCollapse={() => panelRef.current?.focus()}
              onSubmit={async (content) => {
                await actions.commentMutation.mutateAsync({ ...prLocator(pr), content });
              }}
            />
          </div>
          {filtered.length === 0 ? (
            <p className="py-2 text-muted-foreground">No matching PR comments.</p>
          ) : (
            <div className="space-y-2">
              {filtered.map((thread) => (
                <div key={thread.id} className="rounded-md border border-border">
                  {renderThread(thread, () => void window.setTimeout(() => panelRef.current?.focus(), 0))}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
      <p className="mt-auto border-t border-border bg-muted/40 px-2.5 py-1.5 text-2xs text-muted-foreground">
        M new comment · F filter · Esc close
      </p>
    </aside>
  );
}
