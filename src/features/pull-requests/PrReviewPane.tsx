import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  commandErrorMessage,
  prLocator,
  addPullRequestLabel,
  addPullRequestReviewer,
  removePullRequestLabel,
  removePullRequestReviewer,
  setPullRequestReviewerRequired,
  type PrLocatorInput,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { focusPrimaryGrid, isEditableTarget } from "@/lib/utils";
import type { usePreviewZoom } from "@/lib/usePreviewZoom";
import { useLatestRef } from "@/lib/useLatestRef";
import { PreviewEmptyState, SELECT_EMPTY_HINT } from "@/components/StateDisplay";
import { ConfirmDialog, useConfirm } from "@/components/ConfirmDialog";
import { PrReviewHeader } from "./PrReviewHeader";
import { ReviewTab } from "./PrReviewTabContents";
import { usePrReviewQuery } from "./usePrReviewQuery";

export const noPrSelected = <PreviewEmptyState message="Select a pull request." hint={SELECT_EMPTY_HINT} />;

/**
 * One review tab: the PR header, a reviewer / label error and the tab's body.
 * Without `children` the body is the conversation; with them the header is one
 * line. Each tab has its own copy, since a dock panel's content is
 * self-contained (it may be split into its own pane next to another tab). Only
 * the active tab renders, so this costs nothing until the user splits them.
 */
export function PrReviewPane({
  selectedPr,
  zoomState,
  children,
}: {
  selectedPr: ReviewPullRequestSummary | null;
  zoomState: ReturnType<typeof usePreviewZoom>;
  children?: ReactNode;
}) {
  const { zoom, zoomIn, zoomOut, resetZoom } = zoomState;
  const compactHeader = children !== undefined;
  const queryClient = useQueryClient();
  const reviewQuery = usePrReviewQuery(selectedPr);
  const review = reviewQuery.data ?? null;

  // Reviewer management lives in the header now, but the mutations belong
  // here (alongside the review query) so the header can stay presentational.
  const [reviewerError, setReviewerError] = useState<string | null>(null);
  // A reviewer / label failure belongs to the PR it happened on.
  const selectedKey = selectedPr
    ? `${selectedPr.organizationId}:${selectedPr.repositoryId}:${selectedPr.pullRequestId}`
    : null;
  const currentSelection = useLatestRef(selectedPr);
  useEffect(() => setReviewerError(null), [selectedKey]);
  function isSelected(target: PrLocatorInput): boolean {
    const selected = currentSelection.current;
    return !!selected
      && selected.organizationId === target.organizationId
      && selected.repositoryId === target.repositoryId
      && selected.pullRequestId === target.pullRequestId;
  }
  function onReviewerChange(_data: unknown, target: PrLocatorInput) {
    if (isSelected(target)) setReviewerError(null);
    void queryClient.invalidateQueries({
      queryKey: ["prReview", target.organizationId, target.repositoryId, target.pullRequestId],
    });
    void queryClient.invalidateQueries({ queryKey: ["myReviews", target.organizationId] });
    void queryClient.invalidateQueries({ queryKey: ["myCreatedPullRequests", target.organizationId] });
  }
  function onReviewerError(error: unknown, target: PrLocatorInput) {
    if (isSelected(target)) setReviewerError(commandErrorMessage(error));
  }
  const reviewerRequiredMutation = useMutation({
    mutationFn: setPullRequestReviewerRequired,
    onSuccess: onReviewerChange,
    onError: onReviewerError,
  });
  const removeReviewerMutation = useMutation({
    mutationFn: removePullRequestReviewer,
    onSuccess: onReviewerChange,
    onError: onReviewerError,
  });
  const addReviewerMutation = useMutation({
    mutationFn: addPullRequestReviewer,
    onSuccess: onReviewerChange,
    onError: onReviewerError,
  });
  const addLabelMutation = useMutation({
    mutationFn: addPullRequestLabel,
    onSuccess: onReviewerChange,
    onError: onReviewerError,
  });
  const removeLabelMutation = useMutation({
    mutationFn: removePullRequestLabel,
    onSuccess: onReviewerChange,
    onError: onReviewerError,
  });
  const reviewerActionsBusy =
    reviewerRequiredMutation.isPending ||
    removeReviewerMutation.isPending ||
    addReviewerMutation.isPending ||
    addLabelMutation.isPending ||
    removeLabelMutation.isPending;
  // A failed refresh keeps what is on screen, with whatever is being written in it.
  const paneError = reviewerError
    ?? (reviewQuery.isRefetchError ? `Could not refresh: ${commandErrorMessage(reviewQuery.error)}` : null);
  const { confirm: confirmRemoval, dialogProps: removalDialogProps } = useConfirm();

  // Esc / ← step back to the grid from anywhere in the preview that is not a
  // text field (composer Esc is handled locally and stops propagation first).
  function handlePreviewKeyDown(event: React.KeyboardEvent) {
    // Ctrl/Cmd +, -, 0 zoom the preview, matching the buttons' tooltips.
    // Checked before the editable-target bailout below so it also works while
    // a comment editor has focus, same as a browser's own zoom keys.
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      if (event.key === "=" || event.key === "+") {
        event.preventDefault();
        zoomIn();
        return;
      }
      if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        zoomOut();
        return;
      }
      if (event.key === "0") {
        event.preventDefault();
        resetZoom();
        return;
      }
    }
    if (isEditableTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape" || event.key === "ArrowLeft") {
      event.preventDefault();
      focusPrimaryGrid();
    }
  }

  return (
    <aside
      data-review-preview="true"
      onKeyDown={handlePreviewKeyDown}
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-card"
    >
      <PrReviewHeader
        selectedPr={selectedPr}
        review={review}
        reviewerActionsBusy={reviewerActionsBusy}
        onToggleReviewerRequired={(reviewer) => {
          if (!selectedPr || !reviewer.id) return;
          reviewerRequiredMutation.mutate({
            ...prLocator(selectedPr),
            reviewerId: reviewer.id,
            isRequired: !reviewer.isRequired,
          });
        }}
        onAddReviewer={(request) => {
          if (selectedPr) addReviewerMutation.mutate({ ...prLocator(selectedPr), ...request });
        }}
        onAddLabel={(name) => {
          if (selectedPr) addLabelMutation.mutate({ ...prLocator(selectedPr), name });
        }}
        onRemoveLabel={(label) => {
          if (selectedPr) {
            removeLabelMutation.mutate({ ...prLocator(selectedPr), labelId: label.id });
          }
        }}
        onRemoveReviewer={(reviewer) => {
          if (!selectedPr || !reviewer.id) return;
          const reviewerId = reviewer.id;
          confirmRemoval({
            title: "Remove reviewer",
            message: `Remove ${reviewer.displayName} as a reviewer?`,
            confirmLabel: "Remove",
            destructive: true,
            onConfirm: () =>
              removeReviewerMutation.mutate({ ...prLocator(selectedPr), reviewerId }),
          });
        }}
        compact={compactHeader}
      />
      {paneError ? (
        <div className="shrink-0 border-b border-border bg-destructive/10 px-3 py-1 text-xs text-destructive">
          {paneError}
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col overflow-auto" style={{ zoom }}>
        {!selectedPr ? noPrSelected : compactHeader ? children : (
            <ReviewTab
              pr={selectedPr}
              review={review}
              loading={reviewQuery.isPending}
              error={reviewQuery.isLoadingError ? commandErrorMessage(reviewQuery.error) : null}
            />
          )}
      </div>
      {removalDialogProps ? <ConfirmDialog {...removalDialogProps} /> : null}
    </aside>
  );
}
