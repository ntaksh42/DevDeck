import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Clock, FileDiff, GitCommit, Loader2, MessageSquare, XCircle } from "lucide-react";
import {
  listPullRequestChanges,
  listPullRequestCommits,
  listPullRequestPolicies,
  prLocator,
  type PrPolicy,
  type PrThread,
  type PullRequestReview,
} from "@/lib/azdoCommands";
import { navigateToPullRequest } from "@/lib/crossLinks";
import { whenSettled } from "@/lib/settledFetch";
import { formatDate, formatRelativeDate } from "@/lib/utils";
import { VOTE_ICONS, VOTE_TEXT_CLASSES, voteTone } from "@/features/pull-requests/voteVisual";
import type { InboxEntry } from "./inboxPresentation";

const MAX_FILES_COLLAPSED = 6;
const MAX_COMMITS_COLLAPSED = 5;
const MAX_THREADS_COLLAPSED = 5;

function policyBadgeClass(status: string): string {
  switch (status) {
    case "approved":
      return "border-success/30 bg-success/10 text-success";
    case "rejected":
    case "broken":
      return "border-destructive/30 bg-destructive/10 text-destructive";
    case "running":
    case "queued":
      return "border-warning/30 bg-warning/10 text-warning";
    default:
      return "border-border bg-muted text-muted-foreground";
  }
}

function PolicyIcon({ status }: { status: string }) {
  if (status === "approved") return <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />;
  if (status === "rejected" || status === "broken") return <XCircle className="h-3 w-3 shrink-0" aria-hidden="true" />;
  if (status === "running" || status === "queued") return <Loader2 className="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" />;
  return <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />;
}

function summarizePolicies(policies: PrPolicy[]): { label: string; status: string; title: string } | null {
  if (policies.length === 0) return null;
  const failed = policies.filter((p) => p.status === "rejected" || p.status === "broken");
  const running = policies.filter((p) => p.status === "running" || p.status === "queued");
  const passed = policies.filter((p) => p.status === "approved");
  const title = policies.map((p) => `${p.name}: ${p.status}${p.isBlocking ? " (required)" : ""}`).join("\n");
  if (failed.length > 0) {
    return {
      label: `${failed.length} check${failed.length === 1 ? "" : "s"} failed`,
      status: "rejected",
      title,
    };
  }
  if (running.length > 0) {
    return {
      label: `${running.length} running`,
      status: "running",
      title,
    };
  }
  return {
    label: `${passed.length}/${policies.length} checks passed`,
    status: "approved",
    title,
  };
}

function changeTypeBadge(changeType: string): { short: string; className: string } {
  const normalized = changeType.toLowerCase();
  if (normalized.includes("add")) return { short: "A", className: "bg-success/10 text-success" };
  if (normalized.includes("delete")) return { short: "D", className: "bg-destructive/10 text-destructive" };
  if (normalized.includes("rename")) return { short: "R", className: "bg-info/10 text-info" };
  return { short: "M", className: "bg-warning/10 text-warning" };
}

/** PR status strip: branch policies/CI, Draft/Auto-complete, labels and creation time. */
export function InboxPrOverview({ item, review }: { item: InboxEntry; review: PullRequestReview }) {
  const isAzdo = !!item.webUrl?.includes("/_git/");
  const locator = prLocator({
    organizationId: item.organizationId,
    projectId: item.projectId,
    repositoryId: item.repositoryId,
    pullRequestId: item.subjectId,
  });
  const policiesQuery = useQuery({
    queryKey: ["prReview", item.organizationId, item.repositoryId, item.subjectId, "policies"],
    queryFn: async (context) => {
      await whenSettled({ list: "inbox", id: item.id }, context);
      return listPullRequestPolicies(locator);
    },
    enabled: isAzdo,
    staleTime: 60_000,
    retry: false,
  });
  const policies = policiesQuery.data ?? [];
  const summary = summarizePolicies(policies);
  const blockingUnmet = policies.filter((p) => p.isBlocking && (p.status === "rejected" || p.status === "broken"));
  const hasAnything = !!summary || review.isDraft || review.autoComplete || review.labels.length > 0 || !!review.creationDate;
  if (!hasAnything) return null;

  return (
    <div aria-label="Pull request status" className="flex flex-wrap items-center gap-1.5 text-2xs">
      {summary ? (
        <span
          title={summary.title}
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-px font-medium ${policyBadgeClass(summary.status)}`}
        >
          <PolicyIcon status={summary.status} />
          {summary.label}
        </span>
      ) : null}
      {blockingUnmet.map((policy) => (
        <span
          key={policy.name}
          title={`${policy.name}: ${policy.status} (blocking)`}
          className="inline-flex max-w-48 items-center gap-1 truncate rounded border border-destructive/30 bg-destructive/10 px-1.5 py-px text-destructive"
        >
          {policy.name}
        </span>
      ))}
      {review.isDraft ? (
        <span className="rounded border border-input bg-muted px-1.5 py-px font-medium text-muted-foreground">Draft</span>
      ) : null}
      {review.autoComplete ? (
        <span className="rounded border border-warning/30 bg-warning/10 px-1.5 py-px font-medium text-warning">Auto-complete</span>
      ) : null}
      {review.labels.map((label) => (
        <span
          key={label.id}
          className="rounded border border-border bg-muted/60 px-1.5 py-px text-muted-foreground"
        >
          {label.name}
        </span>
      ))}
      {review.creationDate ? (
        <span className="ml-auto shrink-0 text-muted-foreground" title={formatDate(review.creationDate)}>
          Created {formatRelativeDate(review.creationDate)}
        </span>
      ) : null}
    </div>
  );
}

/** Full reviewer vote list in the PR side column (or inline summary). */
export function InboxPrReviewers({ review }: { review: PullRequestReview }) {
  if (review.reviewers.length === 0) return null;
  const sorted = [...review.reviewers].sort(
    (a, b) => Number(b.isRequired) - Number(a.isRequired) || Number(b.isMe) - Number(a.isMe) || a.displayName.localeCompare(b.displayName),
  );
  return (
    <div aria-label="Reviewer votes">
      <dt className="mb-1 text-2xs text-muted-foreground">Reviewers ({review.reviewers.length})</dt>
      <dd className="space-y-1">
        {sorted.map((reviewer) => {
          const tone = voteTone(reviewer.vote);
          const Icon = VOTE_ICONS[tone];
          return (
            <div
              key={reviewer.id}
              title={`${reviewer.displayName}: ${reviewer.voteLabel}${reviewer.isRequired ? " (required)" : ""}`}
              className="flex min-w-0 items-center gap-1.5 text-xs"
            >
              <Icon className={`h-3 w-3 shrink-0 ${VOTE_TEXT_CLASSES[tone]}`} aria-hidden="true" />
              <span className={`min-w-0 flex-1 truncate ${reviewer.isMe ? "font-semibold text-foreground" : "text-foreground"}`}>
                {reviewer.displayName}{reviewer.isMe ? " (You)" : ""}
              </span>
              {reviewer.isRequired ? (
                <span className="shrink-0 rounded border border-border px-1 text-3xs text-muted-foreground">Req</span>
              ) : null}
            </div>
          );
        })}
      </dd>
    </div>
  );
}

/** Other unresolved conversation threads on the same PR, clickable to jump into the diff. */
export function InboxPrOpenThreads({ item, review, currentThread }: {
  item: InboxEntry;
  review: PullRequestReview;
  currentThread: PrThread | null;
}) {
  const [showAll, setShowAll] = useState(false);
  const others = review.threads.filter(
    (candidate) =>
      !candidate.isResolved &&
      candidate.id !== currentThread?.id &&
      candidate.comments.some((comment) => !comment.isSystem),
  );
  if (others.length === 0) return null;
  const shown = showAll ? others : others.slice(0, MAX_THREADS_COLLAPSED);

  return (
    <section aria-label="Other open threads" className="rounded border border-border">
      <div className="flex items-center gap-1.5 border-b border-border bg-muted/50 px-2.5 py-1 text-2xs font-semibold text-muted-foreground">
        <MessageSquare className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Other open threads ({others.length})</span>
      </div>
      <div className="divide-y divide-border">
        {shown.map((thread) => {
          const firstComment = thread.comments.find((comment) => !comment.isSystem);
          const line = thread.rightLine ?? thread.leftLine;
          const fileName = thread.filePath ? thread.filePath.split("/").pop() : null;
          const where = fileName ? `${fileName}${line != null ? `:${line}` : ""}` : "PR overall";
          const snippet = (firstComment?.content ?? "").replace(/\s+/g, " ").trim();
          return (
            <button
              key={thread.id}
              type="button"
              onClick={() =>
                navigateToPullRequest({
                  organizationId: item.organizationId,
                  repositoryId: item.repositoryId,
                  pullRequestId: item.subjectId,
                  ...(thread.filePath ? { thread: { id: thread.id, filePath: thread.filePath, line } } : {}),
                })
              }
              title={`${thread.filePath ?? "PR overall"} — ${snippet}`}
              className="flex w-full min-w-0 items-baseline gap-2 px-2.5 py-1 text-left text-xs hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
            >
              <span className="shrink-0 font-mono text-2xs text-link">{where}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                {firstComment?.author ? `${firstComment.author}: ` : ""}{snippet || "(no text)"}
              </span>
            </button>
          );
        })}
      </div>
      {others.length > MAX_THREADS_COLLAPSED ? (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="block w-full border-t border-border bg-muted/30 px-2.5 py-1 text-left text-2xs text-link hover:underline focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
        >
          {showAll ? "Show fewer threads" : `Show all ${others.length} open threads`}
        </button>
      ) : null}
    </section>
  );
}

/** Changed files (shared with the diff review cache), clickable to jump to the diff. */
export function InboxPrChangedFiles({ item }: { item: InboxEntry }) {
  const [showAll, setShowAll] = useState(false);
  const locator = prLocator({
    organizationId: item.organizationId,
    projectId: item.projectId,
    repositoryId: item.repositoryId,
    pullRequestId: item.subjectId,
  });
  const changesQuery = useQuery({
    queryKey: ["pullRequestChanges", item.organizationId, item.repositoryId, item.subjectId],
    queryFn: async (context) => {
      await whenSettled({ list: "inbox", id: item.id }, context);
      return listPullRequestChanges(locator);
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
  const files = changesQuery.data?.files ?? [];
  if (changesQuery.isError || (!changesQuery.isLoading && files.length === 0)) return null;
  const shown = showAll ? files : files.slice(0, MAX_FILES_COLLAPSED);

  return (
    <section aria-label="Changed files" className="rounded border border-border">
      <div className="flex items-center gap-1.5 border-b border-border bg-muted/50 px-2.5 py-1 text-2xs font-semibold text-muted-foreground">
        <FileDiff className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Changed files {files.length > 0 ? `(${files.length})` : ""}</span>
        {changesQuery.isLoading ? <Loader2 className="ml-auto h-3 w-3 animate-spin" aria-hidden="true" /> : null}
      </div>
      {files.length > 0 ? (
        <div className="divide-y divide-border">
          {shown.map((file) => {
            const badge = changeTypeBadge(file.changeType);
            const path = file.path.replace(/^\//, "");
            return (
              <button
                key={file.path}
                type="button"
                onClick={() =>
                  navigateToPullRequest({
                    organizationId: item.organizationId,
                    repositoryId: item.repositoryId,
                    pullRequestId: item.subjectId,
                    thread: { id: 0, filePath: file.path, line: 1 },
                  })
                }
                title={path}
                className="flex w-full min-w-0 items-center gap-2 px-2.5 py-1 text-left font-mono text-2xs hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
              >
                <span className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded font-semibold ${badge.className}`}>
                  {badge.short}
                </span>
                <span className="min-w-0 flex-1 truncate text-foreground">{path}</span>
              </button>
            );
          })}
        </div>
      ) : null}
      {files.length > MAX_FILES_COLLAPSED ? (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="block w-full border-t border-border bg-muted/30 px-2.5 py-1 text-left text-2xs text-link hover:underline focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
        >
          {showAll ? "Show fewer files" : `Show all ${files.length} files`}
        </button>
      ) : null}
    </section>
  );
}

/** Recent commits on the PR (shared with the PR commits cache). */
export function InboxPrCommits({ item }: { item: InboxEntry }) {
  const [showAll, setShowAll] = useState(false);
  const locator = prLocator({
    organizationId: item.organizationId,
    projectId: item.projectId,
    repositoryId: item.repositoryId,
    pullRequestId: item.subjectId,
  });
  const commitsQuery = useQuery({
    queryKey: ["prCommits", item.organizationId, item.repositoryId, item.subjectId],
    queryFn: async (context) => {
      await whenSettled({ list: "inbox", id: item.id }, context);
      return listPullRequestCommits(locator);
    },
    staleTime: 60_000,
    retry: false,
  });
  const commits = commitsQuery.data ?? [];
  if (commitsQuery.isError || commits.length === 0) return null;
  const shown = showAll ? commits : commits.slice(0, MAX_COMMITS_COLLAPSED);

  return (
    <section aria-label="Commits" className="rounded border border-border">
      <div className="flex items-center gap-1.5 border-b border-border bg-muted/50 px-2.5 py-1 text-2xs font-semibold text-muted-foreground">
        <GitCommit className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Commits ({commits.length})</span>
      </div>
      <div className="divide-y divide-border">
        {shown.map((commit) => (
          <div key={commit.commitId} className="flex min-w-0 items-baseline gap-2 px-2.5 py-1 text-xs">
            <span className="shrink-0 font-mono text-2xs text-muted-foreground">{commit.shortCommitId}</span>
            <span className="min-w-0 flex-1 truncate text-foreground" title={commit.comment}>
              {commit.comment.split(/\r?\n/)[0]}
            </span>
            {commit.authorName ? (
              <span className="hidden shrink-0 text-2xs text-muted-foreground sm:inline">{commit.authorName}</span>
            ) : null}
            {commit.authorDate ? (
              <span className="shrink-0 tabular-nums text-2xs text-muted-foreground" title={formatDate(commit.authorDate)}>
                {formatRelativeDate(commit.authorDate).replace(/ ago$/, "")}
              </span>
            ) : null}
          </div>
        ))}
      </div>
      {commits.length > MAX_COMMITS_COLLAPSED ? (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="block w-full border-t border-border bg-muted/30 px-2.5 py-1 text-left text-2xs text-link hover:underline focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
        >
          {showAll ? "Show fewer commits" : `Show all ${commits.length} commits`}
        </button>
      ) : null}
    </section>
  );
}
