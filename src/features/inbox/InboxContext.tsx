import type { PrThread, PullRequestReview, WorkItemPreview } from "@/lib/azdoCommands";
import { navigateToWorkItem } from "@/lib/crossLinks";
import { formatRelativeDate } from "@/lib/utils";
import { MarkdownView } from "@/lib/markdown";
import { useMentionIdentityNames } from "@/lib/useMentionIdentityNames";
import { RichHtmlFrame } from "@/features/work-items/RichHtmlFrame";
import { richFieldHtml } from "@/features/work-items/workItemHtml";
import { InboxCodeSnippet } from "./InboxCodeSnippet";
import { Kbd } from "./InboxPreviewPanels";
import { isThreadItem, type InboxEntry } from "./inboxPresentation";

/** A thread a person wrote in (not only system notes such as vote changes). */
function isConversation(thread: PrThread): boolean {
  return thread.comments.some((comment) => !comment.isSystem);
}

/** Open conversations elsewhere in the PR: in the same file, and in total. */
export function openThreadCounts(review: PullRequestReview, thread: PrThread | null) {
  const open = review.threads.filter((candidate) => !candidate.isResolved && isConversation(candidate));
  const others = open.filter((candidate) => candidate.id !== thread?.id);
  return {
    sameFile: thread?.filePath ? others.filter((candidate) => candidate.filePath === thread.filePath).length : 0,
    total: open.length,
  };
}

function ExpandToggle({ expanded, onToggle, label }: { expanded: boolean; onToggle: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      className="rounded text-xs text-link hover:underline focus:outline-none focus:ring-1 focus:ring-ring"
    >
      {expanded ? "▾" : "▸"} {label} <Kbd>D</Kbd>
    </button>
  );
}

function PullRequestSummary({ review }: { review: PullRequestReview }) {
  const me = review.reviewers.find((reviewer) => reviewer.isMe);
  const requiredWaiting = review.reviewers.filter((reviewer) => reviewer.isRequired && reviewer.vote === 0).length;
  const parts = [
    review.createdBy ? `by ${review.createdBy}` : null,
    review.isDraft ? "Draft" : null,
    me ? `Your vote: ${me.voteLabel}` : null,
    requiredWaiting > 0 ? `${requiredWaiting} required reviewer${requiredWaiting === 1 ? "" : "s"} not voted` : null,
    review.autoComplete ? "Auto-complete on" : null,
  ].filter(Boolean);
  return <p className="text-xs text-muted-foreground">{parts.join(" · ")}</p>;
}

function WorkItemSummary({ item, workItem }: { item: InboxEntry; workItem: WorkItemPreview }) {
  const parent = workItem.relations.find((relation) => relation.relationType === "Parent");
  const stateLine = [
    workItem.workItemType,
    workItem.state,
    workItem.assignedTo ?? "Unassigned",
    workItem.priority ? `P${workItem.priority}` : null,
    workItem.reason ? `Reason: ${workItem.reason}` : null,
    workItem.changedDate ? `changed ${formatRelativeDate(workItem.changedDate)}` : null,
  ].filter(Boolean);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
      <span>{stateLine.join(" · ")}</span>
      {parent ? (
        <button
          type="button"
          onClick={() => navigateToWorkItem({ workItemId: parent.id, organizationId: item.organizationId })}
          className="min-w-0 truncate rounded text-left hover:underline focus:outline-none focus:ring-1 focus:ring-ring"
          title={`Open parent #${parent.id} in DevDeck`}
        >
          Parent: #{parent.id} {parent.title ?? ""}
        </button>
      ) : null}
    </div>
  );
}

type ContextProps = {
  item: InboxEntry;
  review: PullRequestReview | null;
  thread: PrThread | null;
  workItem: WorkItemPreview | null;
};

/** One line under the heading: who opened the PR and where the votes stand, or a work item's reason and parent. */
export function InboxContextSummary({ item, review, workItem }: ContextProps) {
  if (review) return <PullRequestSummary review={review} />;
  if (workItem) return <WorkItemSummary item={item} workItem={workItem} />;
  return null;
}

/** What the comment is about: the code it points at, and how many other conversations are open. */
export function InboxContextCode({ item, review, thread, onOpenDiff }: ContextProps & { onOpenDiff: () => void }) {
  if (!review) return null;
  const counts = isThreadItem(item) ? openThreadCounts(review, thread) : null;
  const path = thread?.filePath ?? null;
  if (!path && !(counts && counts.total > 0)) return null;
  const line = thread?.rightLine ?? thread?.leftLine;
  const nameAt = path ? path.lastIndexOf("/") + 1 : 0;
  return (
    <section aria-label="Context" tabIndex={-1} data-inbox-context="true" className="space-y-1">
      {path && thread ? (
        <div className="rounded border border-border [&_[data-pr-code]]:border-0 [&_[data-pr-code]]:bg-transparent">
          <div className="flex items-center gap-2 border-b border-border bg-muted px-2 py-1 text-xs">
            <span className="flex min-w-0 font-mono" title={`${path}${line != null ? `:${line}` : ""}`}>
              <span className="truncate text-muted-foreground">{path.slice(0, nameAt)}</span>
              <span className="shrink-0 font-semibold">{path.slice(nameAt)}{line != null ? `:${line}` : ""}</span>
            </span>
            <button
              type="button"
              onClick={onOpenDiff}
              className="ml-auto shrink-0 rounded px-1 font-medium text-link hover:underline focus:outline-none focus:ring-2 focus:ring-ring"
            >
              Open diff <Kbd>Shift+Enter</Kbd>
            </button>
          </div>
          <InboxCodeSnippet key={thread.id} item={item} thread={thread} />
        </div>
      ) : null}
      {counts && counts.total > 0 ? (
        <p className="text-2xs text-muted-foreground">
          {counts.sameFile > 0 ? `${counts.sameFile} more open in this file · ` : ""}
          {counts.total} open conversation{counts.total === 1 ? "" : "s"} in the PR
        </p>
      ) : null}
    </section>
  );
}

/** The PR description or work item Description, folded until D opens it. */
export function InboxContextDescription({
  item,
  review,
  workItem,
  expanded,
  onToggleExpanded,
  resolveImageSource,
}: ContextProps & {
  expanded: boolean;
  onToggleExpanded: () => void;
  resolveImageSource: (url: string) => Promise<string | null>;
}) {
  const markdown = review ? review.description : null;
  const mentionDisplayNames = useMentionIdentityNames(item.organizationId, [markdown]);
  const html = !review && workItem ? (richFieldHtml(workItem.descriptionHtml) ?? richFieldHtml(workItem.reproStepsHtml)) : null;
  if (!markdown && !html) return null;
  return (
    <section aria-label="Description" data-inbox-description="true" className={`text-xs ${expanded ? "basis-full" : ""}`}>
      <ExpandToggle expanded={expanded} onToggle={onToggleExpanded} label="Description" />
      {expanded && markdown ? (
        <MarkdownView
          text={markdown}
          className="mt-1 break-words"
          baseUrl={item.webUrl}
          resolveImageSource={resolveImageSource}
          mentionDisplayNames={mentionDisplayNames}
        />
      ) : null}
      {expanded && html && workItem ? (
        <div className="mt-1">
          <RichHtmlFrame
            baseUrl={workItem.webUrl}
            framed={false}
            html={html}
            resolveImageSource={resolveImageSource}
            title="Description"
          />
        </div>
      ) : null}
    </section>
  );
}
