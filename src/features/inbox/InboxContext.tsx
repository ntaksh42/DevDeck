import { useMemo, type ReactNode } from "react";
import type { PipelineRunDetail, PrThread, PullRequestReview, WorkItemPreview } from "@/lib/azdoCommands";
import { navigateToWorkItem } from "@/lib/crossLinks";
import { formatDuration, pipelineRunVisual } from "@/features/pipelines/pipelineStatus";
import { formatDate, formatRelativeDate } from "@/lib/utils";
import { MarkdownView } from "@/lib/markdown";
import { useMentionIdentityNames } from "@/lib/useMentionIdentityNames";
import { RichHtmlFrame } from "@/features/work-items/RichHtmlFrame";
import { richFieldHtml } from "@/features/work-items/workItemHtml";
import { richText } from "./inboxLinks";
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

function pullRequestFacts(review: PullRequestReview, thread: PrThread | null, stacked: boolean): Fact[] {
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
  // When stacked in the side column, the full reviewer vote list is shown right below.
  if (!stacked && requiredWaiting > 0) facts.push({ label: "Reviewers", value: `${requiredWaiting} required not voted` });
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
  if (workItem.severity) facts.push({ label: "Severity", value: workItem.severity, inline: "hidden" });
  const estimate = [
    workItem.storyPoints ? `${workItem.storyPoints} pt` : null,
    workItem.remainingWork ? `${workItem.remainingWork} h left` : null,
  ].filter(Boolean).join(" · ");
  if (estimate) facts.push({ label: "Estimate", value: estimate, inline: "hidden" });
  if (workItem.iterationPath) {
    const sprint = workItem.iterationPath.split("\\").pop() ?? workItem.iterationPath;
    facts.push({ label: "Iteration", value: sprint, title: workItem.iterationPath, inline: "hidden" });
  }
  if (workItem.areaPath) {
    facts.push({ label: "Area", value: workItem.areaPath, inline: "hidden" });
  }
  if (workItem.createdBy) {
    facts.push({
      label: "Created by",
      value: workItem.createdDate
        ? `${workItem.createdBy} (${formatRelativeDate(workItem.createdDate).replace(/ ago$/, "")})`
        : workItem.createdBy,
      title: workItem.createdDate ? formatDate(workItem.createdDate) : undefined,
      inline: "hidden",
    });
  }
  if (workItem.changedDate) {
    facts.push({
      label: "Updated",
      value: formatRelativeDate(workItem.changedDate),
      title: formatDate(workItem.changedDate),
      inline: "hidden",
    });
  }
  if (workItem.tags) {
    const tags = workItem.tags.split(";").map((tag) => tag.trim()).filter(Boolean);
    if (tags.length > 0) {
      facts.push({
        label: "Tags",
        inline: "hidden",
        value: (
          <span className="flex flex-wrap gap-1 pt-0.5">
            {tags.map((tag) => (
              <span key={tag} className="rounded-full border border-border bg-muted px-1.5 text-3xs text-muted-foreground">
                {tag}
              </span>
            ))}
          </span>
        ),
      });
    }
  }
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
          #{parent.id}{parent.title ? ` ${parent.title}` : ""}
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
    ...(review ? pullRequestFacts(review, thread, stacked) : workItem ? workItemFacts(item, workItem, assignee) : run ? pipelineFacts(run) : []),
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
export function InboxContextCode({ item, thread }: Pick<ContextProps, "item" | "thread">) {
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
        </div>
        <InboxCodeSnippet key={thread.id} item={item} thread={thread} />
      </div>
    </section>
  );
}

/** The field's HTML, unless it is only empty markup. */
function writtenHtml(value: string | null | undefined): string | null {
  const html = richFieldHtml(value);
  return html && (richText(html) || /<img\b/i.test(html)) ? html : null;
}

/**
 * The description, above the conversation, where it has the width to be read.
 * Folded, both pull requests and work items keep their first lines so the
 * reader can judge the context without pressing D.
 */
export function InboxDescription({ item, review, workItem, expanded, onToggle, resolveImageSource }: Omit<ContextProps, "thread"> & {
  expanded: boolean;
  onToggle: () => void;
  resolveImageSource: (url: string) => Promise<string | null>;
}) {
  const markdown = review?.description || null;
  const html = useMemo(
    () => (!review && workItem ? (writtenHtml(workItem.descriptionHtml) ?? writtenHtml(workItem.reproStepsHtml)) : null),
    [review, workItem],
  );
  const mentionDisplayNames = useMentionIdentityNames(item.organizationId, [markdown]);
  const start = useMemo(() => (expanded ? "" : richText(html)), [expanded, html]);
  const markdownPreview = useMemo(
    () => (markdown && !expanded ? markdown.replace(/\r?\n+/g, " ").replace(/[#*_`>]+/g, "").trim() : ""),
    [markdown, expanded],
  );
  if (!html && !markdown) return null;
  return (
    <section aria-label="Description" data-inbox-description="true" className="rounded border border-border px-3 py-2 text-xs">
      {markdown && expanded ? (
        <MarkdownView
          text={markdown}
          className="break-words"
          baseUrl={item.webUrl}
          resolveImageSource={resolveImageSource}
          mentionDisplayNames={mentionDisplayNames}
        />
      ) : markdown ? (
        <p className="line-clamp-3 break-words text-foreground">{markdownPreview}</p>
      ) : html && workItem && !expanded ? (
        start ? <p className="line-clamp-4 whitespace-pre-line break-words text-foreground">{start}</p> : null
      ) : html && workItem ? (
        <RichHtmlFrame
          baseUrl={workItem.webUrl}
          framed={false}
          html={html}
          resolveImageSource={resolveImageSource}
          title="Description"
        />
      ) : null}
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="mt-0.5 inline-flex items-center gap-1 rounded text-xs text-link hover:underline focus:outline-none focus:ring-1 focus:ring-ring"
      >
        {expanded ? "Show less" : "Show full description"} <Kbd>D</Kbd>
      </button>
    </section>
  );
}
