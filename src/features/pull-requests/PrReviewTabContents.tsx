import { useCallback, useMemo } from "react";
import { createPrMentionSearch } from "./prMentionSearch";
import { useQuery } from "@tanstack/react-query";
import { Check, Pencil, X } from "lucide-react";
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
import { PrCommentsFold } from "./PrCommentsFold";
import { PrCommentsSection } from "./PrCommentsSection";
import { PrActionBar } from "./PrActionBar";
import { formatPrNumber } from "@/lib/prNumber";
import { PREVIEW_TEXT_INSET } from "@/components/PreviewBand";
import { reviewTriageKey } from "./myReviewsHelpers";
import { usePrReviewActions } from "./usePrReviewActions";
import { ConfirmDialog } from "@/components/ConfirmDialog";

function usePrMentionSearch(organizationId: string, participants?: PullRequestReview["participants"]) {
  return useMemo(() => createPrMentionSearch(organizationId, participants), [organizationId, participants]);
}

// ── Review tab ───────────────────────────────────────────────────────────────

export function ReviewTab({
  pr,
  review,
  loading,
  error,
  commentsOpen,
  onOpenComments,
}: {
  pr: ReviewPullRequestSummary;
  review: PullRequestReview | null;
  loading: boolean;
  error: string | null;
  commentsOpen: boolean;
  onOpenComments: () => void;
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
  const targetBranch = (review.targetRefName ?? pr.targetRefName).replace(/^refs\/heads\//, "");
  const isClosed = pr.status === "completed" || pr.status === "abandoned";
  const userThreads = review.threads.filter((thread) =>
    thread.comments.some((comment) => !comment.isSystem),
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-pane-editable={readOnly ? undefined : "true"}>
      {confirmDialogProps ? <ConfirmDialog {...confirmDialogProps} /> : null}
      <PrActionBar
        myVote={myVote}
        voting={voteMutation.isPending && voteMutation.variables.pullRequestId === pr.pullRequestId && voteMutation.variables.repositoryId === pr.repositoryId}
        closedAs={isClosed ? pr.status : undefined}
        readOnly={readOnly}
        updating={updateMutation.isPending}
        onVote={(vote) => voteMutation.mutate({ ...prLocator(pr), vote })}
        onComplete={() => runPrAction("complete", `Complete (merge) ${formatPrNumber(pr.pullRequestId)} into ${targetBranch} using ${mergeStrategy}?`)}
        menu={{
          isDraft: review.isDraft,
          supportsAzureActions: !pr.organizationId.startsWith("github:"),
          autoComplete: review.autoComplete,
          targetBranch,
          mergeStrategy,
          onSelectMergeStrategy: setMergeStrategy,
          deleteSourceBranch,
          transitionWorkItems,
          onToggleDeleteSourceBranch: () => setDeleteSourceBranch((value) => !value),
          onToggleTransitionWorkItems: () => setTransitionWorkItems((value) => !value),
          onAction: runPrAction,
        }}
      />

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
          <PrCommentsFold
            key={`${pr.organizationId}/${pr.repositoryId}/${pr.pullRequestId}`}
            open={commentsOpen}
            onOpen={onOpenComments}
          >
          <PrCommentsSection
            threads={userThreads}
            reviewers={review.reviewers}
            prKey={`${pr.organizationId}/${pr.repositoryId}/${pr.pullRequestId}`}
            pinned={
            <div data-pr-comment-composer="true" className="py-1.5">
              <CommentComposer
                collapsible
                draftKey={`comment:${reviewTriageKey(pr)}`}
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
              draftKey={`reply:${reviewTriageKey(pr)}:${thread.id}`}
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
          </PrCommentsFold>
        </div>
      </div>

    </div>
  );
}
