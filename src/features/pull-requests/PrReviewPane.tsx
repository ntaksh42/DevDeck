import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { commandErrorMessage, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { focusPrimaryGrid, isEditableTarget } from "@/lib/utils";
import { handlePreviewZoomKey, type usePreviewZoom } from "@/lib/usePreviewZoom";
import { useScrollToStart } from "@/lib/useScrollToStart";
import { PreviewEmptyState, SELECT_EMPTY_HINT } from "@/components/StateDisplay";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { PrReviewHeader } from "./PrReviewHeader";
import { ReviewTab } from "./PrReviewTabContents";
import { reviewTriageKey } from "./myReviewsHelpers";
import { handlePrActionKey } from "./PrActionBar";
import { openReviewerAdder } from "./PrReviewerAdder";
import { usePrReviewerActions } from "./usePrReviewerActions";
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
  const reviewQuery = usePrReviewQuery(selectedPr);
  const review = reviewQuery.data ?? null;

  const reviewers = usePrReviewerActions(selectedPr);
  const selectedKey = selectedPr ? reviewTriageKey(selectedPr) : null;
  const bodyRef = useRef<HTMLDivElement>(null);
  // Comments start closed on every pull request.
  const [comments, setComments] = useState({ key: selectedKey, open: false });
  if (comments.key !== selectedKey) setComments({ key: selectedKey, open: false });
  const openComments = useCallback(() => setComments((current) => ({ ...current, open: true })), []);
  function toggleComments() {
    setComments((current) => ({ ...current, open: !current.open }));
    if (comments.open) return;
    // They open below the description, which can be longer than the pane.
    requestAnimationFrame(() => {
      bodyRef.current?.querySelector("[data-pr-comments]")?.scrollIntoView?.({ block: "start" });
    });
  }
  useScrollToStart(bodyRef, selectedKey);
  // Voting can move the selection on, and loading the next pull request removes
  // what had the focus: keep it here, so the keys work on that one too.
  const hasFocus = useRef(false);
  useLayoutEffect(() => {
    if (!hasFocus.current || document.activeElement !== document.body) return;
    bodyRef.current?.querySelector<HTMLElement>("[data-primary-preview]")?.focus({ preventScroll: true });
  }, [selectedKey, reviewQuery.isPending]);
  // A failed refresh keeps what is on screen, with whatever is being written in it.
  const paneError = reviewers.error
    ?? (reviewQuery.isRefetchError ? `Could not refresh: ${commandErrorMessage(reviewQuery.error)}` : null);

  // Esc / ← step back to the grid from anywhere in the preview that is not a
  // text field (composer Esc is handled locally and stops propagation first).
  function handlePreviewKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    // Ctrl/Cmd +, -, 0 zoom the preview, matching the buttons' tooltips.
    // Checked before the editable-target bailout below so it also works while
    // a comment editor has focus, same as a browser's own zoom keys.
    if (handlePreviewZoomKey(event, { zoomIn, zoomOut, resetZoom })) return;
    if (isEditableTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
    if (handlePrActionKey(event)) return;
    if (event.key === "+") {
      event.preventDefault();
      openReviewerAdder();
    } else if (event.key === "Escape" || event.key === "ArrowLeft") {
      event.preventDefault();
      focusPrimaryGrid();
    }
  }

  return (
    <aside
      data-review-preview="true"
      onKeyDown={handlePreviewKeyDown}
      onFocus={() => { hasFocus.current = true; }}
      onBlur={(event) => {
        // Not when the focused element is being removed.
        if (event.target.isConnected && !event.currentTarget.contains(event.relatedTarget)) hasFocus.current = false;
      }}
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-card"
    >
      <PrReviewHeader
        selectedPr={selectedPr}
        review={review}
        reviewerActionsBusy={reviewers.busy}
        onToggleReviewerRequired={reviewers.toggleRequired}
        onAddReviewer={reviewers.addReviewer}
        onAddLabel={reviewers.addLabel}
        onRemoveLabel={reviewers.removeLabel}
        onRemoveReviewer={reviewers.removeReviewer}
        commentsOpen={comments.open}
        onToggleComments={toggleComments}
        compact={compactHeader}
      />
      {paneError ? (
        <div className="shrink-0 border-b border-border bg-destructive/10 px-3 py-1 text-xs text-destructive">
          {paneError}
        </div>
      ) : null}
      <div ref={bodyRef} className="flex min-h-0 flex-1 flex-col overflow-auto" style={{ zoom }}>
        {!selectedPr ? noPrSelected : compactHeader ? children : (
            <ReviewTab
              pr={selectedPr}
              review={review}
              loading={reviewQuery.isPending}
              commentsOpen={comments.open}
              onOpenComments={openComments}
              error={reviewQuery.isLoadingError ? commandErrorMessage(reviewQuery.error) : null}
            />
          )}
      </div>
      {reviewers.removalDialogProps ? <ConfirmDialog {...reviewers.removalDialogProps} /> : null}
    </aside>
  );
}
