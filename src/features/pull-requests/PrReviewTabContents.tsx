import { usePreviewColumns } from "@/components/usePreviewColumns";
import { useCallback, useMemo } from "react";
import { createPrMentionSearch } from "./prMentionSearch";
import { useQuery } from "@tanstack/react-query";
import { Check, Loader2, Pencil, X } from "lucide-react";
import {
  getAppSettings,
  prLocator,
  type PullRequestReview,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { focusPrimaryPreview, isImeComposing } from "@/lib/utils";
import { fetchWorkItemImageCached } from "@/lib/workItemImageCache";
import { MarkdownView } from "@/lib/markdown";
import { useMentionIdentityNames } from "@/lib/useMentionIdentityNames";
import { LoadingState, ErrorState, PreviewEmptyState } from "@/components/StateDisplay";
import { CommentComposer } from "./CommentComposer";
import { PrThreadCard } from "./PrThreadCard";
import { PrPreviewSection } from "./PrPreviewSection";
import { PrMergeRequirements } from "./PrMergeRequirements";
import { PrLinkedWorkItems } from "./PrLinkedWorkItems";
import { PrChangedFiles } from "./PrChangedFiles";
import { PrCommentsSection } from "./PrCommentsSection";
import { PrOverflowMenu } from "./PrOverflowMenu";
import { openPrDiffReview } from "./diff-review/openPrDiffReview";
import { PREVIEW_TEXT_INSET } from "@/components/PreviewBand";
import { VOTE_BADGE_CLASSES, voteTone } from "./voteVisual";
import { usePrReviewActions } from "./usePrReviewActions";
import { NativeSelect } from "@/components/SearchBar";
import { ConfirmDialog } from "@/components/ConfirmDialog";

function usePrMentionSearch(organizationId: string, participants?: PullRequestReview["participants"]) {
  return useMemo(() => createPrMentionSearch(organizationId, participants), [organizationId, participants]);
}

type VoteValue = -10 | -5 | 0 | 5 | 10;

const VOTE_OPTIONS: { vote: VoteValue; label: string }[] = [
  { vote: 10, label: "Approve" },
  { vote: 5, label: "Suggestions" },
  { vote: -5, label: "Wait" },
  { vote: -10, label: "Reject" },
  { vote: 0, label: "No vote" },
];

// ── Review tab ───────────────────────────────────────────────────────────────

export function ReviewTab({
  pr,
  review,
  loading,
  error,
}: {
  pr: ReviewPullRequestSummary;
  review: PullRequestReview | null;
  loading: boolean;
  error: string | null;
}) {
  const {
    actionError,
    voteMutation,
    commentMutation,
    statusMutation,
    editMutation,
    deleteMutation,
    updateMutation,
    detailsMutation,
    mergeStrategy,
    setMergeStrategy,
    deleteSourceBranch,
    setDeleteSourceBranch,
    transitionWorkItems,
    setTransitionWorkItems,
    editingDetails,
    setEditingDetails,
    draftTitle,
    setDraftTitle,
    draftDescription,
    setDraftDescription,
    startEditingDetails,
    saveDetails,
    runPrAction,
    confirmDialogProps,
  } = usePrReviewActions(pr);

  const imageTarget = pr.webUrl?.includes("/_git/") ? {
    organizationId: pr.organizationId,
    projectId: pr.projectId,
    pr: { repositoryId: pr.repositoryId, pullRequestId: pr.pullRequestId },
  } : undefined;
  const mentionSearch = usePrMentionSearch(pr.organizationId, review?.participants);
  const descriptionMentionNames = useMentionIdentityNames(pr.organizationId, [
    review?.description,
  ]);
  const resolvePreviewImage = useCallback(
    (url: string) => fetchWorkItemImageCached({ organizationId: pr.organizationId, url }),
    [pr.organizationId],
  );

  const settingsQuery = useQuery({
    queryKey: ["appSettings"],
    queryFn: getAppSettings,
    staleTime: 5 * 60_000,
  });
  const readOnly = settingsQuery.data?.readOnlyValidationModeEnabled ?? false;

  // Keep a focus target (Ctrl+P) present even on loading/error states.
  const columns = usePreviewColumns("pullRequests");
  if (loading) {
    return (
      <div data-primary-preview="true" tabIndex={-1} className="min-h-0 flex-1 outline-none">
        <LoadingState />
      </div>
    );
  }
  if (error) {
    return (
      <div data-primary-preview="true" tabIndex={-1} className="min-h-0 flex-1 outline-none">
        <ErrorState message={error} />
      </div>
    );
  }
  if (!review) {
    return (
      <div data-primary-preview="true" tabIndex={-1} className="min-h-0 flex-1 outline-none">
        <PreviewEmptyState message="No review data." />
      </div>
    );
  }

  const myVote = review.reviewers.find((reviewer) => reviewer.isMe)?.vote ?? pr.myVote;
  const isReviewer = review.reviewers.some((reviewer) => reviewer.isMe);
  const isClosed = pr.status === "completed" || pr.status === "abandoned";
  const userThreads = review.threads.filter((thread) =>
    thread.comments.some((comment) => !comment.isSystem),
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-pane-editable={readOnly ? undefined : "true"}>
      {confirmDialogProps ? <ConfirmDialog {...confirmDialogProps} /> : null}
      {/* Primary diff action + vote on the left; merge controls + overflow menu on the right. */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-1.5 gap-y-1 border-b border-border px-2 py-1 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => openPrDiffReview(pr)}
            title="Review the changed files (V)"
            className="inline-flex h-7 items-center gap-1.5 rounded-md bg-primary px-2.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring"
          >
            Review files <kbd className="rounded bg-primary-foreground/20 px-1 font-mono text-3xs">V</kbd>
          </button>
          {isReviewer ? (
            <label htmlFor="pr-vote-select" className="sr-only sm:not-sr-only font-medium text-muted-foreground">
              Vote
            </label>
          ) : null}
          <select
            id="pr-vote-select"
            value={myVote}
            disabled={readOnly || isClosed || voteMutation.isPending}
            title={
              readOnly
                ? "Read-only validation mode is enabled"
                : isClosed
                  ? `Pull request is ${pr.status}`
                  : "Your vote"
            }
            onChange={(event) =>
              voteMutation.mutate({
                ...prLocator(pr),
                vote: Number(event.target.value) as VoteValue,
              })
            }
            aria-label="Your vote"
            className={`h-7 rounded-md border px-2 font-medium outline-none focus:ring-2 focus:ring-ring disabled:opacity-50 ${VOTE_BADGE_CLASSES[voteTone(myVote)]}`}
          >
            {VOTE_OPTIONS.map((option) => (
              <option key={option.vote} value={option.vote}>
                {option.label}
              </option>
            ))}
          </select>
          {voteMutation.isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-hidden="true" />
          ) : null}
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <NativeSelect
            compact
            aria-label="Merge strategy"
            value={mergeStrategy}
            disabled={readOnly || isClosed || updateMutation.isPending}
            onChange={(event) => setMergeStrategy(event.target.value)}
          >
            <option value="squash">Squash</option>
            <option value="noFastForward">Merge</option>
            <option value="rebase">Rebase</option>
            <option value="rebaseMerge">Rebase + merge</option>
          </NativeSelect>
          <button
            type="button"
            disabled={readOnly || isClosed || updateMutation.isPending}
            title={
              readOnly
                ? "Read-only validation mode is enabled"
                : isClosed
                  ? `Pull request is ${pr.status}`
                  : undefined
            }
            onClick={() =>
              runPrAction("complete", `Complete (merge) this pull request using ${mergeStrategy}?`)
            }
            className="h-7 rounded border border-success/30 bg-success/10 px-2 font-medium text-success hover:bg-success/20 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Complete
          </button>
          {updateMutation.isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-hidden="true" />
          ) : null}
          <PrOverflowMenu
            isDraft={review.isDraft}
            isAbandoned={pr.status === "abandoned"}
            autoComplete={review.autoComplete}
            readOnly={readOnly}
            pending={updateMutation.isPending}
            mergeStrategy={mergeStrategy}
            deleteSourceBranch={deleteSourceBranch}
            transitionWorkItems={transitionWorkItems}
            onToggleDeleteSourceBranch={() => setDeleteSourceBranch((value) => !value)}
            onToggleTransitionWorkItems={() => setTransitionWorkItems((value) => !value)}
            onAction={runPrAction}
          />
        </div>
      </div>

      {actionError ? (
        <div className="m-2 shrink-0 rounded-md border border-destructive/30 bg-destructive/10 px-2 py-1 text-xs text-destructive">
          {actionError}
        </div>
      ) : null}

      <div
        className="min-h-0 flex-1 overflow-y-auto outline-none"
        data-primary-preview="true"
        aria-keyshortcuts="Control+P"
        tabIndex={-1}
      >
        <div ref={columns.ref} style={columns.style} className={`min-h-full ${columns.className}`}>
          <div className="min-w-0">
            <PrMergeRequirements pr={pr} reviewers={review.reviewers} />
            {/* Description (title and author/branch are shown in the header above). */}
            <PrPreviewSection
              title="Description"
              collapseId="description"
              className="px-2"
              headerAction={
                !editingDetails ? (
                  <button
                    type="button"
                    onClick={() => startEditingDetails(review.title ?? "", review.description ?? "")}
                    aria-label="Edit title and description"
                    title="Edit title and description"
                    className="rounded p-0.5 text-muted-foreground hover:bg-background hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : null
              }
            >
              {editingDetails ? (
                <div className="grid gap-2 pb-2">
                  <label className="grid gap-1">
                    <span className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Title
                    </span>
                    <input
                      autoFocus
                      value={draftTitle}
                      onChange={(event) => setDraftTitle(event.target.value)}
                      onKeyDown={(event) => {
                        // Enter / Escape that confirm or cancel an IME conversion belong to the IME.
                        if (isImeComposing(event)) return;
                        if (event.key === "Escape") {
                          event.stopPropagation();
                          setEditingDetails(false);
                        } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                          event.preventDefault();
                          saveDetails();
                        }
                      }}
                      className="h-8 rounded-md border border-input bg-field px-2 text-sm outline-none focus:ring-2 focus:ring-ring"
                      aria-label="Pull request title"
                    />
                  </label>
                  <label className="grid gap-1">
                    <span className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Description
                    </span>
                    <textarea
                      value={draftDescription}
                      onChange={(event) => setDraftDescription(event.target.value)}
                      onKeyDown={(event) => {
                        // Enter / Escape that confirm or cancel an IME conversion belong to the IME.
                        if (isImeComposing(event)) return;
                        if (event.key === "Escape") {
                          event.stopPropagation();
                          setEditingDetails(false);
                        } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                          event.preventDefault();
                          saveDetails();
                        }
                      }}
                      rows={4}
                      className="resize-y rounded-md border border-input bg-field px-2 py-1 text-xs outline-none focus:ring-2 focus:ring-ring"
                      aria-label="Pull request description"
                    />
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={saveDetails}
                      disabled={!draftTitle.trim() || detailsMutation.isPending}
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingDetails(false)}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-xs hover:bg-accent"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      Cancel
                    </button>
                    <span className="text-2xs text-muted-foreground">Ctrl+Enter to save · Esc to cancel</span>
                  </div>
                </div>
              ) : (
                <div className={`pb-1 ${PREVIEW_TEXT_INSET}`}>
                  {review.description ? (
                    <MarkdownView
                      text={review.description}
                      className="text-xs text-foreground"
                      resolveImageSource={resolvePreviewImage}
                      baseUrl={pr.webUrl}
                      mentionDisplayNames={descriptionMentionNames}
                    />
                  ) : (
                    <p className="text-xs italic text-muted-foreground">No description.</p>
                  )}
                </div>
              )}
            </PrPreviewSection>

            <PrLinkedWorkItems pr={pr} />
            <PrChangedFiles pr={pr} />
          </div>
          {columns.divider}
          <div className="min-w-0">
            <PrCommentsSection
              threads={userThreads}
              reviewers={review.reviewers}
              prKey={`${pr.organizationId}/${pr.repositoryId}/${pr.pullRequestId}`}
              pinned={
              <div data-pr-comment-composer="true" className="py-1.5">
                <CommentComposer
                  collapsible
                  destination={{ scope: "Comment on PR", detail: `!${pr.pullRequestId}` }}
                  placeholder="Add a comment…"
                  shortcut="M"
                  busy={commentMutation.isPending}
                  mentionSearch={mentionSearch}
                  imageTarget={imageTarget}
                  onSubmit={(content) =>
                    commentMutation.mutateAsync({ ...prLocator(pr), content }).then(() => undefined)
                  }
                  onSubmitted={() => {
                    focusPrimaryPreview();
                  }}
                />
              </div>
              }
              renderThread={(thread) => (
              <PrThreadCard
                key={thread.id}
                thread={thread}
                reviewNavigation
                busy={commentMutation.isPending || statusMutation.isPending}
                mentionSearch={mentionSearch}
                imageTarget={imageTarget}
                resolveImageSource={resolvePreviewImage}
                baseUrl={pr.webUrl}
                organizationId={pr.organizationId}
                codeContext={{
                  organizationId: pr.organizationId,
                  projectId: pr.projectId,
                  repositoryId: pr.repositoryId,
                  pullRequestId: pr.pullRequestId,
                }}
                onReply={(content) =>
                  commentMutation.mutateAsync({
                    ...prLocator(pr),
                    threadId: thread.id,
                    content,
                  }).then(() => undefined)
                }
                onToggleStatus={() => {
                  statusMutation.mutate({
                    ...prLocator(pr),
                    threadId: thread.id,
                    status: thread.isResolved ? "active" : "closed",
                  });
                }}
                onEditComment={(commentId, content) =>
                  editMutation.mutateAsync({
                    ...prLocator(pr),
                    threadId: thread.id,
                    commentId,
                    content,
                  }).then(() => undefined)
                }
                onDeleteComment={(commentId) =>
                  deleteMutation.mutateAsync({
                    ...prLocator(pr),
                    threadId: thread.id,
                    commentId,
                  })
                }
              />
              )}
            />
          </div>
        </div>
      </div>

    </div>
  );
}
