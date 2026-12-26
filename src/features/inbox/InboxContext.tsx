import type { PrThread, PullRequestReview, WorkItemPreview } from "@/lib/azdoCommands";
import { navigateToWorkItem } from "@/lib/crossLinks";
import { formatRelativeDate } from "@/lib/utils";
import { MarkdownView } from "@/lib/markdown";
import { useMentionIdentityNames } from "@/lib/useMentionIdentityNames";
import { RichHtmlFrame } from "@/features/work-items/RichHtmlFrame";
import { richFieldHtml } from "@/features/work-items/workItemHtml";
import { InboxCodeSnippet } from "./InboxCodeSnippet";
import type { InboxEntry } from "./inboxPresentation";

/** A thread a person wrote in (not only system notes such as vote changes). */
function isConversation(thread: PrThread): boolean {
  return thread.comments.some((comment) => !comment.isSystem);
}

/** Open conversations elsewhere in the PR: in the same file, and in all. */
export function openThreadCounts(review: PullRequestReview, thread: PrThread | null) {
  const open = review.threads.filter((candidate) => !candidate.isResolved && isConversation(candidate));
  const others = open.filter((candidate) => candidate.id !== thread?.id);
  return {
    sameFile: thread?.filePath ? others.filter((candidate) => candidate.filePath === thread.filePath).length : 0,
    others: others.length,
  };
}

function ExpandToggle({ expanded, onToggle, label }: { expanded: boolean; onToggle: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      title={`${label} (D)`}
      className="rounded text-xs text-link hover:underline focus:outline-none focus:ring-1 focus:ring-ring"
    >
      {label}
    </button>
  );
}

function PullRequestSummary({ review, thread }: { review: PullRequestReview; thread: PrThread | null }) {
  const me = review.reviewers.find((reviewer) => reviewer.isMe);
  const requiredWaiting = review.reviewers.filter((reviewer) => reviewer.isRequired && reviewer.vote === 0).length;
  const counts = openThreadCounts(review, thread);
  const details = [
    review.createdBy ? `by ${review.createdBy}` : null,
    requiredWaiting > 0 ? `${requiredWaiting} required reviewer${requiredWaiting === 1 ? "" : "s"} not voted` : null,
  ].filter(Boolean).join(" · ");
  return (
    <>
      {review.isDraft ? <span>Draft</span> : null}
      {me ? <span title={details}>Your vote: {me.vote === 0 ? "none" : me.voteLabel}</span> : null}
      {review.autoComplete ? <span>Auto-complete on</span> : null}
      {counts.others > 0 ? (
        <span title={counts.sameFile > 0 ? `${counts.sameFile} in this file` : undefined}>
          {counts.others} more open thread{counts.others === 1 ? "" : "s"}
        </span>
      ) : null}
    </>
  );
}

function WorkItemSummary({ item, workItem }: { item: InboxEntry; workItem: WorkItemPreview }) {
  const parent = workItem.relations.find((relation) => relation.relationType === "Parent");
  const state = [
    workItem.workItemType,
    workItem.state,
    workItem.assignedTo ?? "Unassigned",
    workItem.priority ? `P${workItem.priority}` : null,
  ].filter(Boolean).join(" · ");
  const details = [
    workItem.reason ? `Reason: ${workItem.reason}` : null,
    workItem.changedDate ? `changed ${formatRelativeDate(workItem.changedDate)}` : null,
  ].filter(Boolean).join(" · ");
  return (
    <>
      <span title={details}>{state}</span>
      {parent ? (
        <button
          type="button"
          onClick={() => navigateToWorkItem({ workItemId: parent.id, organizationId: item.organizationId })}
          className="min-w-0 truncate rounded text-left text-link hover:underline focus:outline-none focus:ring-1 focus:ring-ring"
          title={`Open parent #${parent.id} in DevDeck: ${parent.title ?? ""}`}
        >
          Parent: #{parent.id}
        </button>
      ) : null}
    </>
  );
}

type ContextProps = {
  item: InboxEntry;
  review: PullRequestReview | null;
  thread: PrThread | null;
  workItem: WorkItemPreview | null;
};

/** Where the PR or work item stands, as parts of the line under the notes. */
export function InboxContextSummary({ item, review, thread, workItem }: ContextProps) {
  if (review) return <PullRequestSummary review={review} thread={thread} />;
  if (workItem) return <WorkItemSummary item={item} workItem={workItem} />;
  return null;
}

/** The code the comment points at. */
export function InboxContextCode({ item, thread, onOpenDiff }: Pick<ContextProps, "item" | "thread"> & { onOpenDiff: () => void }) {
  const path = thread?.filePath;
  if (!path) return null;
  const line = thread.rightLine ?? thread.leftLine;
  const nameAt = path.lastIndexOf("/") + 1;
  return (
    <section aria-label="Context" tabIndex={-1} data-inbox-context="true">
      <div className="rounded border border-border [&_[data-pr-code]]:border-0 [&_[data-pr-code]]:bg-transparent">
        <div className="flex items-center gap-2 border-b border-border bg-muted px-3 py-1.5 text-xs">
          <span className="flex min-w-0 font-mono" title={`${path}${line != null ? `:${line}` : ""}`}>
            <span className="truncate text-muted-foreground">{path.slice(0, nameAt).replace(/^\//, "")}</span>
            <span className="shrink-0 font-semibold">{path.slice(nameAt)}{line != null ? `:${line}` : ""}</span>
          </span>
          <button
            type="button"
            onClick={onOpenDiff}
            title="Open diff (Shift+Enter)"
            className="ml-auto shrink-0 rounded px-1 font-medium text-link hover:underline focus:outline-none focus:ring-2 focus:ring-ring"
          >
            Open diff
          </button>
        </div>
        <InboxCodeSnippet key={thread.id} item={item} thread={thread} />
      </div>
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
