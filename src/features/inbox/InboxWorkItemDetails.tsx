import { useMemo, useState } from "react";
import { GitPullRequest, Link2 } from "lucide-react";
import type { WorkItemPreview } from "@/lib/azdoCommands";
import { navigateToPullRequest, navigateToWorkItem } from "@/lib/crossLinks";
import { RichHtmlFrame } from "@/features/work-items/RichHtmlFrame";
import { richFieldHtml } from "@/features/work-items/workItemHtml";
import { richText } from "./inboxLinks";
import type { InboxEntry } from "./inboxPresentation";

function writtenHtml(value: string | null | undefined): string | null {
  const html = richFieldHtml(value);
  return html && (richText(html) || /<img\b/i.test(html)) ? html : null;
}

function RichSection({
  title,
  rawHtml,
  baseUrl,
  resolveImageSource,
  defaultExpanded,
}: {
  title: string;
  rawHtml: string;
  baseUrl: string | null;
  resolveImageSource: (url: string) => Promise<string | null>;
  defaultExpanded: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const preview = useMemo(() => richText(rawHtml), [rawHtml]);
  return (
    <section aria-label={title} className="rounded border border-border px-3 py-2 text-xs">
      <div className="mb-1 flex items-center gap-2">
        <span className="text-2xs font-semibold text-muted-foreground">{title}</span>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="ml-auto rounded text-2xs text-link hover:underline focus:outline-none focus:ring-1 focus:ring-ring"
        >
          {expanded ? "Show less" : "Show full"}
        </button>
      </div>
      {expanded ? (
        <RichHtmlFrame
          baseUrl={baseUrl}
          framed={false}
          html={rawHtml}
          resolveImageSource={resolveImageSource}
          title={title}
        />
      ) : preview ? (
        <p className="line-clamp-3 whitespace-pre-line break-words text-foreground">{preview}</p>
      ) : null}
    </section>
  );
}

/** Acceptance Criteria, Repro Steps (when Description exists too) and System Info. */
export function InboxWorkItemExtraFields({
  workItem,
  expanded,
  resolveImageSource,
}: {
  workItem: WorkItemPreview;
  expanded: boolean;
  resolveImageSource: (url: string) => Promise<string | null>;
}) {
  const hasDescription = useMemo(() => !!writtenHtml(workItem.descriptionHtml), [workItem.descriptionHtml]);
  const ac = useMemo(() => writtenHtml(workItem.acceptanceCriteriaHtml), [workItem.acceptanceCriteriaHtml]);
  const repro = useMemo(
    () => (hasDescription ? writtenHtml(workItem.reproStepsHtml) : null),
    [hasDescription, workItem.reproStepsHtml],
  );
  const sysInfo = useMemo(() => writtenHtml(workItem.systemInfoHtml), [workItem.systemInfoHtml]);
  if (!ac && !repro && !sysInfo) return null;

  return (
    <>
      {ac ? (
        <RichSection
          title="Acceptance Criteria"
          rawHtml={ac}
          baseUrl={workItem.webUrl}
          resolveImageSource={resolveImageSource}
          defaultExpanded={expanded}
        />
      ) : null}
      {repro ? (
        <RichSection
          title="Repro Steps"
          rawHtml={repro}
          baseUrl={workItem.webUrl}
          resolveImageSource={resolveImageSource}
          defaultExpanded={expanded}
        />
      ) : null}
      {sysInfo ? (
        <RichSection
          title="System Info"
          rawHtml={sysInfo}
          baseUrl={workItem.webUrl}
          resolveImageSource={resolveImageSource}
          defaultExpanded={false}
        />
      ) : null}
    </>
  );
}

/** Linked pull requests shown directly so the user sees whether a fix PR exists and its vote. */
export function InboxWorkItemPullRequests({ item, workItem }: { item: InboxEntry; workItem: WorkItemPreview }) {
  if (workItem.pullRequests.length === 0) return null;
  return (
    <section aria-label="Linked pull requests" className="rounded border border-border">
      <div className="flex items-center gap-1.5 border-b border-border bg-muted/50 px-2.5 py-1 text-2xs font-semibold text-muted-foreground">
        <GitPullRequest className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Linked pull requests ({workItem.pullRequests.length})</span>
      </div>
      <div className="divide-y divide-border">
        {workItem.pullRequests.map((pr) => (
          <button
            key={`${pr.repositoryId}:${pr.pullRequestId}`}
            type="button"
            onClick={() =>
              navigateToPullRequest({
                organizationId: item.organizationId,
                repositoryId: pr.repositoryId,
                pullRequestId: pr.pullRequestId,
              })
            }
            className="flex w-full min-w-0 items-center gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
          >
            <span className="shrink-0 tabular-nums font-semibold text-link">!{pr.pullRequestId}</span>
            <span className="min-w-0 flex-1 truncate text-foreground">{pr.title}</span>
            {pr.status ? (
              <span className={`shrink-0 rounded border px-1.5 py-px text-2xs font-medium ${
                pr.status.toLowerCase() === "completed"
                  ? "border-success/30 bg-success/10 text-success"
                  : pr.status.toLowerCase() === "abandoned"
                    ? "border-border bg-muted text-muted-foreground"
                    : "border-warning/30 bg-warning/10 text-warning"
              }`}>
                {pr.status}
              </span>
            ) : null}
            {pr.myVoteLabel ? (
              <span className="shrink-0 text-2xs text-muted-foreground">You: {pr.myVoteLabel}</span>
            ) : null}
          </button>
        ))}
      </div>
    </section>
  );
}

/** Related / child work items besides the parent link already shown in the facts column. */
export function InboxWorkItemRelations({ item, workItem }: { item: InboxEntry; workItem: WorkItemPreview }) {
  const [showAll, setShowAll] = useState(false);
  const others = workItem.relations.filter((rel) => rel.relationType !== "Parent");
  if (others.length === 0) return null;
  const shown = showAll ? others : others.slice(0, 5);
  return (
    <section aria-label="Related work items" className="rounded border border-border">
      <div className="flex items-center gap-1.5 border-b border-border bg-muted/50 px-2.5 py-1 text-2xs font-semibold text-muted-foreground">
        <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Related work items ({others.length})</span>
      </div>
      <div className="divide-y divide-border">
        {shown.map((rel) => (
          <button
            key={`${rel.relationType}:${rel.id}`}
            type="button"
            onClick={() => navigateToWorkItem({ workItemId: rel.id, organizationId: item.organizationId })}
            className="flex w-full min-w-0 items-center gap-2 px-2.5 py-1 text-left text-xs hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
          >
            <span className="shrink-0 rounded bg-muted px-1 text-3xs font-medium text-muted-foreground">{rel.relationType}</span>
            <span className="shrink-0 tabular-nums text-link">#{rel.id}</span>
            <span className="min-w-0 flex-1 truncate text-foreground">{rel.title ?? ""}</span>
            {rel.state ? <span className="shrink-0 text-2xs text-muted-foreground">{rel.state}</span> : null}
          </button>
        ))}
      </div>
      {others.length > 5 ? (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="block w-full border-t border-border bg-muted/30 px-2.5 py-1 text-left text-2xs text-link hover:underline focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
        >
          {showAll ? "Show fewer" : `Show all ${others.length} related items`}
        </button>
      ) : null}
    </section>
  );
}
