import type { ReactNode } from "react";
import type { PipelineRunDetail, PrThread, PullRequestReview, WorkItemPreview } from "@/lib/azdoCommands";
import { navigateToWorkItem } from "@/lib/crossLinks";
import { formatDuration, pipelineRunVisual } from "@/features/pipelines/pipelineStatus";
import { formatDate, formatRelativeDate } from "@/lib/utils";
import { MarkdownView } from "@/lib/markdown";
import { useMentionIdentityNames } from "@/lib/useMentionIdentityNames";
import { RichHtmlFrame } from "@/features/work-items/RichHtmlFrame";
import { richFieldHtml } from "@/features/work-items/workItemHtml";
import { InboxCodeSnippet } from "./InboxCodeSnippet";
import { Kbd } from "./InboxPreviewPanels";
import { shortRefName, type InboxEntry } from "./inboxPresentation";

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

type ContextProps = {
  item: InboxEntry;
  review: PullRequestReview | null;
  thread: PrThread | null;
  workItem: WorkItemPreview | null;
  /** The failed run of a pipeline item. */
  run?: PipelineRunDetail | null;
  /** The control that changes who the work item is assigned to; without it the name is shown. */
  assignee?: ReactNode;
};

/** `label` names the value in the side column; the one-line form shows it only when `inline` asks for it. */
type Fact = { label: string; value: ReactNode; title?: string; inline?: "value" | "labelled" | "hidden" };

function pullRequestFacts(review: PullRequestReview, thread: PrThread | null): Fact[] {
  const me = review.reviewers.find((reviewer) => reviewer.isMe);
  const requiredWaiting = review.reviewers.filter((reviewer) => reviewer.isRequired && reviewer.vote === 0).length;
  const counts = openThreadCounts(review, thread);
  const status = [review.isDraft ? "Draft" : null, review.autoComplete ? "Auto-complete on" : null].filter(Boolean).join(" · ");
  const facts: Fact[] = [
    { label: "Branch", value: `${shortRefName(review.sourceRefName)} → ${shortRefName(review.targetRefName)}` },
  ];
  if (review.createdBy) facts.push({ label: "Author", value: review.createdBy, inline: "hidden" });
  if (status) facts.push({ label: "Status", value: status });
  if (me) facts.push({ label: "Your vote", value: me.vote === 0 ? "None" : me.voteLabel, inline: "labelled" });
  if (requiredWaiting > 0) facts.push({ label: "Reviewers", value: `${requiredWaiting} required not voted` });
  if (counts.others > 0) {
    facts.push({
      label: "In this PR",
      value: `${counts.others} ${thread ? "more " : ""}open thread${counts.others === 1 ? "" : "s"}`,
      title: counts.sameFile > 0 ? `${counts.sameFile} in this file` : undefined,
    });
  }
  return facts;
}

function workItemFacts(item: InboxEntry, workItem: WorkItemPreview, assignee: ReactNode): Fact[] {
  const parent = workItem.relations.find((relation) => relation.relationType === "Parent");
  const facts: Fact[] = [
    { label: "Type", value: workItem.workItemType },
    {
      label: "State",
      value: workItem.state,
      title: [
        workItem.reason ? `Reason: ${workItem.reason}` : null,
        workItem.changedDate ? `changed ${formatRelativeDate(workItem.changedDate)}` : null,
      ].filter(Boolean).join(" · "),
    },
    { label: "Assigned to", value: assignee ?? workItem.assignedTo ?? "Unassigned" },
  ];
  if (workItem.priority) facts.push({ label: "Priority", value: `P${workItem.priority}` });
  if (parent) {
    facts.push({
      label: "Parent",
      inline: "labelled",
      value: (
        <button
          type="button"
          onClick={() => navigateToWorkItem({ workItemId: parent.id, organizationId: item.organizationId })}
          className="rounded text-left text-link hover:underline focus:outline-none focus:ring-1 focus:ring-ring"
          title={`Open parent #${parent.id} in DevDeck: ${parent.title ?? ""}`}
        >
          #{parent.id}
        </button>
      ),
    });
  }
  return facts;
}

function pipelineFacts({ run }: PipelineRunDetail): Fact[] {
  const facts: Fact[] = [];
  if (run.sourceBranch) facts.push({ label: "Branch", value: shortRefName(run.sourceBranch) });
  facts.push({ label: "Result", value: pipelineRunVisual(run.status, run.result).label });
  if (run.finishTime) facts.push({ label: "Finished", value: formatRelativeDate(run.finishTime), title: formatDate(run.finishTime) });
  if (run.startTime && run.finishTime) facts.push({ label: "Duration", value: formatDuration(run.startTime, run.finishTime) });
  if (run.requestedFor) facts.push({ label: "Requested by", value: run.requestedFor, inline: "hidden" });
  return facts;
}

/** Where the PR or work item stands: named values in the side column, or one line above a narrow conversation. */
export function InboxContextFacts({ item, review, thread, workItem, run, assignee, stacked }: ContextProps & { stacked: boolean }) {
  const facts: Fact[] = [
    item.repositoryName
      ? { label: "Repository", value: stacked ? `${item.projectName} / ${item.repositoryName}` : item.repositoryName, title: item.projectName }
      : { label: "Project", value: item.projectName },
    ...(review ? pullRequestFacts(review, thread) : workItem ? workItemFacts(item, workItem, assignee) : run ? pipelineFacts(run) : []),
  ];
  if (stacked) {
    return (
      <dl className="space-y-2.5 text-xs">
        {facts.map((fact) => (
          <div key={fact.label} title={fact.title}>
            <dt className="text-2xs text-muted-foreground">{fact.label}</dt>
            <dd className="break-words text-foreground">{fact.value}</dd>
          </div>
        ))}
      </dl>
    );
  }
  return facts.filter((fact) => fact.inline !== "hidden").map((fact) => (
    <span key={fact.label} title={fact.title ?? fact.label} className="break-all">
      {fact.inline === "labelled" ? `${fact.label}: ` : null}{fact.value}
    </span>
  ));
}

/** The code the comment points at. */
export function InboxContextCode({ item, thread, onOpenDiff }: Pick<ContextProps, "item" | "thread"> & { onOpenDiff: () => void }) {
  const path = thread?.filePath;
  if (!path) return null;
  const line = thread.rightLine ?? thread.leftLine;
  const nameAt = path.lastIndexOf("/") + 1;
  return (
    <section aria-label="Context" tabIndex={-1} data-inbox-context="true">
      <div className="[&_[data-pr-code]]:border-0 [&_[data-pr-code]]:bg-transparent">
        <div className="flex items-center gap-2 rounded-t border-b border-border bg-muted px-3 py-1.5 text-xs">
          <span className="flex min-w-0 font-mono" title={`${path}${line != null ? `:${line}` : ""}`}>
            <span className="truncate text-muted-foreground">{path.slice(0, nameAt).replace(/^\//, "")}</span>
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
    </section>
  );
}

function descriptionOf(review: PullRequestReview | null, workItem: WorkItemPreview | null) {
  return {
    markdown: review?.description || null,
    html: !review && workItem ? (richFieldHtml(workItem.descriptionHtml) ?? richFieldHtml(workItem.reproStepsHtml)) : null,
  };
}

/** Folds the PR description or work item Description; absent when there is none. */
export function InboxDescriptionToggle({ review, workItem, expanded, onToggle }: Pick<ContextProps, "review" | "workItem"> & {
  expanded: boolean;
  onToggle: () => void;
}) {
  const { markdown, html } = descriptionOf(review, workItem);
  if (!markdown && !html) return null;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      className="inline-flex items-center gap-1 rounded text-xs text-link hover:underline focus:outline-none focus:ring-1 focus:ring-ring"
    >
      Description <Kbd>D</Kbd>
    </button>
  );
}

/** The description itself, above the conversation, where it has the width to be read. */
export function InboxDescription({ item, review, workItem, resolveImageSource }: Omit<ContextProps, "thread"> & {
  resolveImageSource: (url: string) => Promise<string | null>;
}) {
  const { markdown, html } = descriptionOf(review, workItem);
  const mentionDisplayNames = useMentionIdentityNames(item.organizationId, [markdown]);
  if (!markdown && !html) return null;
  return (
    <section aria-label="Description" data-inbox-description="true" className="rounded border border-border px-3 py-2 text-xs">
      {markdown ? (
        <MarkdownView
          text={markdown}
          className="break-words"
          baseUrl={item.webUrl}
          resolveImageSource={resolveImageSource}
          mentionDisplayNames={mentionDisplayNames}
        />
      ) : html && workItem ? (
        <RichHtmlFrame
          baseUrl={workItem.webUrl}
          framed={false}
          html={html}
          resolveImageSource={resolveImageSource}
          title="Description"
        />
      ) : null}
    </section>
  );
}
