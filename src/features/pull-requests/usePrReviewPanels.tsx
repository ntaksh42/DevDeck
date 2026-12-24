import { useEffect, useState, type ReactNode } from "react";
import { usePublishAgentListScope, type AgentListScope } from "@/components/agent/agentListScope";
import { usePublishAgentSubject } from "@/components/agent/agentSubject";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  commandErrorMessage,
  getPullRequestReview,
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
import { whenSettled } from "@/lib/settledFetch";
import { usePreviewZoom } from "@/lib/usePreviewZoom";
import { useLatestRef } from "@/lib/useLatestRef";
import { PreviewEmptyState, SELECT_EMPTY_HINT } from "@/components/StateDisplay";
import type { DockablePanelSpec } from "@/components/DockableWorkspace";
import { PrReviewHeader } from "./PrReviewHeader";
import { PrReviewToolbar } from "./PrReviewToolbar";
import { ReviewTab } from "./PrReviewTabContents";
import { ResultTab } from "./PrSecondaryTabs";
import { LINKED_WORK_ITEMS_PANEL_ID, LinkedWorkItemsPanel } from "./LinkedWorkItemsPanel";
import { useHasResult } from "@/components/agent-notes/AgentResultMark";
import { useAgentNoteSummary } from "@/components/agent-notes/useAgentNoteSummaries";
import { ConfirmDialog, useConfirm } from "@/components/ConfirmDialog";

export { columnFilterNotes, prAgentList } from "./prAgentList";

/**
 * Builds the PR review tabs (Conversation/Result) as
 * flat `DockablePanelSpec` entries for the caller to place alongside its own
 * results grid in one `DockableWorkspace`.
 *
 * These used to live inside their own nested `DockableWorkspace` rendered as
 * a single "Preview" panel of the caller's grid -- a second dockview
 * instance inside a panel of the first. That nesting was fragile in the
 * desktop app: panel content could collapse to zero height (dockview's
 * `.dv-content-container` isn't itself a flex parent, so a root relying on
 * `flex-1` rather than `h-full` would render blank), and dragging a tab
 * inside the inner instance didn't reliably register. Flattening avoids
 * both -- there is exactly one dockview per screen.
 *
 * `anchor` (Conversation) has no `position`; the caller supplies one
 * (typically split to the right of its grid panel). `secondary` are already
 * positioned `within` the anchor's group as tabs, except the optional linked
 * Work Items pane, which is docked below the caller's `"grid"` panel as its own
 * always-visible group.
 */
export function usePrReviewPanels({
  selectedPr,
  maximized = false,
  onToggleMaximize,
  onOpenLinkedWorkItems,
  resultCommentRequest = 0,
  agentList,
}: {
  selectedPr: ReviewPullRequestSummary | null;
  /** The visible list, offered to the Agent panel as "This list". */
  agentList?: AgentListScope;
  maximized?: boolean;
  onToggleMaximize?: () => void;
  /** When set, adds the linked Work Items tab and its header button. */
  onOpenLinkedWorkItems?: () => void;
  /** Bumped by R on the grid: the Result tab enters agent-note comment mode. */
  resultCommentRequest?: number;
}): { anchor: DockablePanelSpec; secondary: DockablePanelSpec[] } {
  const { canZoomIn, canZoomOut, resetZoom, zoom, zoomIn, zoomOut } = usePreviewZoom();
  usePublishAgentListScope(agentList);
  usePublishAgentSubject(
    selectedPr
      ? {
          kind: "pull-request",
          id: selectedPr.pullRequestId,
          title: selectedPr.title,
          organizationId: selectedPr.organizationId,
          projectId: selectedPr.projectId,
          repositoryId: selectedPr.repositoryId,
          repositoryName: selectedPr.repositoryName,
          webUrl: selectedPr.webUrl,
        }
      : null,
  );

  const reviewQuery = useQuery({
    queryKey: [
      "prReview",
      selectedPr?.organizationId,
      selectedPr?.repositoryId,
      selectedPr?.pullRequestId,
    ],
    queryFn: async (context) => {
      const locator = prLocator(selectedPr as ReviewPullRequestSummary);
      await whenSettled({ list: "pr", id: locator.pullRequestId }, context);
      return getPullRequestReview(locator);
    },
    enabled: !!selectedPr,
    staleTime: 60_000,
  });

  // Reviewer management lives in the header now, but the mutations belong
  // here (alongside the review query) so the header can stay presentational.
  const queryClient = useQueryClient();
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

  const noPrSelected = <PreviewEmptyState message="Select a pull request." hint={SELECT_EMPTY_HINT} />;

  // Each tab gets its own copy of the header/error banner/fetching row, since
  // a dockview panel's content is now self-contained (the tab may end up
  // split into its own pane, visible alongside another tab rather than
  // switched with it). Only the active tab actually renders at a time by
  // default, so this costs nothing until the user splits them apart.
  function withChrome(body: ReactNode, compactHeader = false) {
    return (
      <aside
        data-review-preview="true"
        onKeyDown={handlePreviewKeyDown}
        className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-card"
      >
        <PrReviewHeader
          selectedPr={selectedPr}
          review={reviewQuery.data ?? null}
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
        {reviewerError ? (
          <div className="shrink-0 border-b border-border bg-destructive/10 px-3 py-1 text-xs text-destructive">
            {reviewerError}
          </div>
        ) : null}
        <div className="flex min-h-0 flex-1 flex-col overflow-auto" style={{ zoom }}>
          {body}
        </div>
        {removalDialogProps ? <ConfirmDialog {...removalDialogProps} /> : null}
      </aside>
    );
  }

  const hasResult = useHasResult("pull-request", selectedPr?.pullRequestId);
  const noteSummary = useAgentNoteSummary("pull-request", selectedPr?.pullRequestId ?? -1);
  const resultTabTitle =
    noteSummary && noteSummary.needsYou > 0
      ? `Result (${noteSummary.needsYou}!)`
      : hasResult
        ? "Result •"
        : "Result";

  // Shared by every review tab: shown in the tab strip for whichever is active.
  const toolbar = (
    <PrReviewToolbar
      selectedPr={selectedPr}
      title={reviewQuery.data?.title ?? null}
      maximized={maximized}
      onToggleMaximize={onToggleMaximize}
      onOpenLinkedWorkItems={onOpenLinkedWorkItems}
      refreshing={reviewQuery.isFetching}
      onRefresh={() => {
        if (!selectedPr) return;
        void queryClient.invalidateQueries({
          queryKey: ["prReview", selectedPr.organizationId, selectedPr.repositoryId, selectedPr.pullRequestId],
        });
        void queryClient.invalidateQueries({
          queryKey: ["pullRequestChanges", selectedPr.organizationId, selectedPr.repositoryId, selectedPr.pullRequestId],
        });
      }}
      zoom={zoom}
      canZoomIn={canZoomIn}
      canZoomOut={canZoomOut}
      onZoomIn={zoomIn}
      onZoomOut={zoomOut}
      onResetZoom={resetZoom}
    />
  );

  const anchor: DockablePanelSpec = {
    id: "review",
    title: "Conversation",
    headerActions: toolbar,
    content: withChrome(
      !selectedPr ? (
        noPrSelected
      ) : (
        <ReviewTab
          pr={selectedPr}
          review={reviewQuery.data ?? null}
          loading={reviewQuery.isLoading}
          error={reviewQuery.isError ? commandErrorMessage(reviewQuery.error) : null}
        />
      ),
    ),
  };

  // Result stays included even without a configured folder since ResultTab
  // renders its own "not configured" empty state.
  const secondary: DockablePanelSpec[] = [
    {
      id: "result",
      title: resultTabTitle,
      headerActions: toolbar,
      content: withChrome(!selectedPr ? noPrSelected : (
        <ResultTab selectedPr={selectedPr} commentModeRequest={resultCommentRequest} />
      ), true),
      position: { relativeTo: "review", direction: "within" },
    },
    ...(onOpenLinkedWorkItems
      ? [
          {
            id: LINKED_WORK_ITEMS_PANEL_ID,
            title: "Work Items",
            // No PR header/zoom chrome: the PR header in the Conversation pane
            // already covers it. Docked below the caller's "grid" panel (not
            // below "review") so the Conversation group stays a direct child
            // of the horizontal split and keeps its width resize handle.
            content: !selectedPr ? noPrSelected : <LinkedWorkItemsPanel pr={selectedPr} />,
            position: { relativeTo: "grid", direction: "below" },
            initialHeight: 400,
            minHeight: 140,
          } satisfies DockablePanelSpec,
        ]
      : []),
  ];

  return { anchor, secondary };
}
