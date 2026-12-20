import {
  AlertTriangle,
  CheckCircle2,
  Loader,
  MessageSquare,
  X,
  XCircle,
} from "lucide-react";
import { formatRelativeDate } from "@/lib/utils";
import { formatPrNumber } from "@/lib/prNumber";
import type {
  PrLabel,
  PrReviewer,
  PullRequestReview,
  ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { VOTE_DOT_CLASSES, voteTone } from "./voteVisual";
import { type AddReviewerRequest, PrReviewerAdder } from "./PrReviewerAdder";
import { PrLabelsRow } from "./PrLabelsRow";

const BADGE_BASE =
  "inline-flex h-5 shrink-0 items-center gap-1 rounded border px-1.5 text-2xs font-medium leading-4";

function shortRef(refName: string): string {
  return refName.replace(/^refs\/heads\//, "");
}

function StateBadge({ isDraft, status }: { isDraft: boolean; status?: string }) {
  const normalized = status?.toLowerCase();
  if (normalized === "completed") {
    return (
      <span
        className={`${BADGE_BASE} border-success/30 bg-success/10 text-success`}
      >
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        Completed
      </span>
    );
  }
  if (normalized === "abandoned") {
    return (
      <span
        className={`${BADGE_BASE} border-border bg-muted text-muted-foreground`}
      >
        Abandoned
      </span>
    );
  }
  if (isDraft) {
    return (
      <span
        className={`${BADGE_BASE} border-input bg-muted text-muted-foreground`}
      >
        Draft
      </span>
    );
  }
  return (
    <span
      className={`${BADGE_BASE} border-success/30 bg-success/10 text-success`}
    >
      <span
        className="h-1.5 w-1.5 rounded-full bg-emerald-500"
        aria-hidden="true"
      />
      Active
    </span>
  );
}

// CI verdict badge. Mirrors MyReviewsGrid's CiBadge colors/icons, but with a
// text label since the header has room. An unknown/none verdict renders nothing
// so a missing CI fetch never reads as a state.
function ciBadge(pr: ReviewPullRequestSummary) {
  const status = pr.ciStatus ?? "none";
  if (status === "failed") {
    const detail = pr.ciContext ? pr.ciContext : String(pr.ciCheckCount);
    return (
      <span
        key="ci"
        className={`${BADGE_BASE} border-destructive/30 bg-destructive/10 text-destructive`}
        title={pr.ciContext ? `Failed pipeline: ${pr.ciContext} (${pr.ciCheckCount} checks)` : `${pr.ciCheckCount} checks failed`}
      >
        <XCircle className="h-3 w-3" aria-hidden="true" />
        CI failed · {detail}
      </span>
    );
  }
  if (status === "succeeded") {
    return (
      <span
        key="ci"
        className={`${BADGE_BASE} border-success/30 bg-success/10 text-success`}
      >
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        CI passed
      </span>
    );
  }
  if (status === "in_progress") {
    return (
      <span
        key="ci"
        className={`${BADGE_BASE} border-warning/30 bg-warning/10 text-warning`}
      >
        <Loader className="h-3 w-3 animate-spin" aria-hidden="true" />
        CI running
      </span>
    );
  }
  return null;
}

function conflictsBadge(pr: ReviewPullRequestSummary) {
  if (pr.mergeStatus !== "conflicts") return null;
  return (
    <span
      key="conflicts"
      className={`${BADGE_BASE} border-destructive/30 bg-destructive/10 text-destructive`}
      title="This pull request has merge conflicts"
    >
      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
      Conflicts
    </span>
  );
}

function autoCompleteBadge(review: PullRequestReview | null) {
  if (!review?.autoComplete) return null;
  return (
    <span
      key="autoComplete"
      className={`${BADGE_BASE} border-info/30 bg-info/10 text-info`}
      title="Auto-complete is enabled for this pull request"
    >
      Auto-complete
    </span>
  );
}

function approvedBadge(review: PullRequestReview | null) {
  if (!review || review.reviewers.length === 0) return null;
  const total = review.reviewers.length;
  const approved = review.reviewers.filter(
    (reviewer) => reviewer.vote === 10,
  ).length;
  const complete = approved >= total;
  return (
    <span
      key="approved"
      className={`${BADGE_BASE} ${
        complete
          ? "border-success/30 bg-success/10 text-success"
          : "border-border bg-muted text-muted-foreground"
      }`}
      title={`${approved} of ${total} reviewers approved`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${approved > 0 ? "bg-emerald-500" : "bg-muted-foreground/30"}`}
        aria-hidden="true"
      />
      {approved} / {total} approved
    </span>
  );
}

// Comment activity badge. Counts only threads that carry a human comment
// (mirrors the user-thread filter in usePrReviewPanels) so auto-generated system
// threads such as votes and ref updates do not inflate the number. Highlights
// when any thread is still unresolved; renders nothing when there are no
// comment threads so an empty PR does not show a "0".
function commentsBadge(review: PullRequestReview | null) {
  if (!review) return null;
  const commentThreads = review.threads.filter((thread) =>
    thread.comments.some((comment) => !comment.isSystem),
  );
  if (commentThreads.length === 0) return null;
  const unresolved = commentThreads.filter(
    (thread) => !thread.isResolved,
  ).length;
  const hasUnresolved = unresolved > 0;
  return (
    <span
      key="comments"
      className={`${BADGE_BASE} ${
        hasUnresolved
          ? "border-warning/30 bg-warning/10 text-warning"
          : "border-border bg-muted text-muted-foreground"
      }`}
      title={`${commentThreads.length} comment thread${
        commentThreads.length === 1 ? "" : "s"
      }, ${unresolved} unresolved`}
    >
      <MessageSquare className="h-3 w-3" aria-hidden="true" />
      {hasUnresolved
        ? `${unresolved} unresolved`
        : `${commentThreads.length} resolved`}
    </span>
  );
}

// Persistent PR header shown above every tab. Pulls live fields from `review`
// when available and falls back to the cached summary `selectedPr` otherwise,
// so the title/branch/state stay populated while the review query loads.
export function PrReviewHeader({
  selectedPr,
  review,
  reviewerActionsBusy = false,
  onToggleReviewerRequired,
  onRemoveReviewer,
  onAddReviewer,
  onAddLabel,
  onRemoveLabel,
  compact = false,
}: {
  selectedPr: ReviewPullRequestSummary | null;
  review: PullRequestReview | null;
  reviewerActionsBusy?: boolean;
  onToggleReviewerRequired?: (reviewer: PrReviewer) => void;
  onRemoveReviewer?: (reviewer: PrReviewer) => void;
  onAddReviewer?: (request: AddReviewerRequest) => void;
  onAddLabel?: (name: string) => void;
  onRemoveLabel?: (label: PrLabel) => void;
  /** One line (id + title) instead of the full metadata block. */
  compact?: boolean;
}) {
  if (!selectedPr) return null;

  const title = review?.title ?? selectedPr.title;

  // Result-style tabs need the room for their own content; the full metadata
  // is one tab away in Conversation.
  if (compact) {
    return (
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-2 py-1">
        <h2 className="min-w-0 flex-1 truncate text-xs text-foreground" title={title}>
          <span className="font-mono font-semibold">{formatPrNumber(selectedPr.pullRequestId)}</span>{" "}
          {title}
        </h2>
      </div>
    );
  }

  const isDraft = review?.isDraft ?? selectedPr.isDraft;
  const createdBy = review?.createdBy ?? selectedPr.createdBy;
  const creationDate = review?.creationDate ?? selectedPr.creationDate;
  const sourceRef = review?.sourceRefName ?? null;
  const targetRef = review?.targetRefName ?? selectedPr.targetRefName;
  const branchLabel = sourceRef
    ? `${shortRef(sourceRef)} → ${shortRef(targetRef)}`
    : `→ ${shortRef(targetRef)}`;
  const branchTitle = sourceRef ? branchLabel : `into ${shortRef(targetRef)}`;

  // Only state and problems (CI, conflicts, open threads) sit in the colored
  // badge row; approvals live with the reviewers they summarize.
  const statusBadges = [
    ciBadge(selectedPr),
    conflictsBadge(selectedPr),
    commentsBadge(review),
    autoCompleteBadge(review),
  ].filter(Boolean);
  const reviewers = review?.reviewers ?? [];

  // Keep title/state together, then metadata and aligned reviewer/label rows.
  return (
    <div className="flex shrink-0 flex-col gap-1 border-b border-border px-2 py-1">
      <div className="flex min-w-0 items-start gap-2">
        <h2
          className="min-w-0 flex-1 break-words text-[18px] font-bold leading-snug tracking-tight text-blue-950 dark:text-blue-100"
          title={title}
        >
          {title}
        </h2>
        <StateBadge isDraft={isDraft} status={selectedPr.status} />
      </div>
      <div
        role="group"
        aria-label="Pull request metadata"
        className="flex min-w-0 flex-col gap-1"
      >
        {statusBadges.length > 0 ? (
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            {statusBadges}
          </div>
        ) : null}
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          {sourceRef && (
            <p className="min-w-0 break-all font-mono text-xs text-foreground" title={branchTitle}>
              {shortRef(sourceRef)}
            </p>
          )}
          <p className="min-w-0 break-words text-xs text-muted-foreground">
            <span className="font-mono font-semibold text-foreground">
              {formatPrNumber(selectedPr.pullRequestId)}
            </span>
            {" · "}
            {createdBy ?? "Unknown"}
            {creationDate ? ` · opened ${formatRelativeDate(creationDate)}` : ""}
          </p>
          <span className="ml-auto min-w-0 break-all rounded bg-primary/10 px-1.5 font-mono text-xs font-semibold text-link" title={branchTitle}>
            → {shortRef(targetRef)}
          </span>
        </div>
        {reviewers.length > 0 || onAddReviewer ? (
          <div className="grid min-w-0 grid-cols-[4rem_minmax(0,1fr)] items-baseline gap-1">
            <span className="text-xs text-muted-foreground">Reviewers</span>
            <div className="flex min-w-0 flex-wrap items-center gap-1">
              {approvedBadge(review)}
              {reviewers.map((reviewer) => (
                <span
                  key={reviewer.id ?? `${reviewer.displayName}-${reviewer.isMe}`}
                  className="group/rev relative inline-flex h-5 max-w-full flex-wrap items-center gap-1 rounded border border-border bg-muted px-1.5 text-2xs leading-4 text-foreground [overflow-wrap:anywhere]"
                  title={`${reviewer.voteLabel}${reviewer.isRequired ? " (Required)" : ""}`}
                >
                  <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-0.5 rounded-t ${VOTE_DOT_CLASSES[voteTone(reviewer.vote)]}`} />
                  {reviewer.displayName}
                  {reviewer.isMe ? " (you)" : ""}
                  <span
                    className={`inline-block h-1.5 w-1.5 rounded-full ${VOTE_DOT_CLASSES[voteTone(reviewer.vote)]}`}
                    aria-hidden="true"
                  />
                  {reviewer.id && onToggleReviewerRequired && onRemoveReviewer ? (
                    <>
                      <button
                        type="button"
                        disabled={reviewerActionsBusy}
                        onClick={() => onToggleReviewerRequired(reviewer)}
                        title={reviewer.isRequired ? "Make optional" : "Make required"}
                        aria-label={`${reviewer.isRequired ? "Make optional" : "Make required"}: ${reviewer.displayName}`}
                        className={`rounded px-1 text-2xs font-medium uppercase tracking-wide text-muted-foreground transition-opacity hover:bg-background hover:text-foreground disabled:opacity-50 ${
                          reviewer.isRequired
                            ? ""
                            : "opacity-0 group-hover/rev:opacity-100 group-focus-within/rev:opacity-100"
                        }`}
                      >
                        {reviewer.isRequired ? "Req" : "Opt"}
                      </button>
                      <button
                        type="button"
                        disabled={reviewerActionsBusy}
                        onClick={() => onRemoveReviewer(reviewer)}
                        aria-label={`Remove reviewer ${reviewer.displayName}`}
                        title="Remove reviewer"
                        className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-background hover:text-destructive group-hover/rev:opacity-100 group-focus-within/rev:opacity-100 disabled:opacity-50"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </>
                  ) : null}
                </span>
              ))}
              {onAddReviewer ? (
                <PrReviewerAdder
                  organizationId={selectedPr.organizationId}
                  existingReviewerIds={
                    new Set(reviewers.flatMap((reviewer) => (reviewer.id ? [reviewer.id] : [])))
                  }
                  canAddMe={!reviewers.some((reviewer) => reviewer.isMe)}
                  busy={reviewerActionsBusy}
                  onAdd={onAddReviewer}
                />
              ) : null}
            </div>
          </div>
        ) : null}
        {onAddLabel && onRemoveLabel ? (
          <PrLabelsRow
            labels={review?.labels ?? []}
            busy={reviewerActionsBusy}
            onAdd={onAddLabel}
            onRemove={onRemoveLabel}
          />
        ) : null}
      </div>
    </div>
  );
}
