import { memo, Suspense, useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { commandErrorMessage, type Organization } from "@/lib/azdoCommands";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { LoadingState, ErrorState } from "@/components/StateDisplay";
import { NAVIGATE_PIPELINE_RUN_EVENT, type NavigatePipelineRunDetail } from "@/lib/crossLinks";
import { handlePaneFocusKey } from "@/lib/paneFocus";
import { MyReviewsGrid } from "@/features/pull-requests/MyReviewsGrid";
import type { MyReviewsSelectRequest } from "@/features/pull-requests/MyReviewsGrid";
import type { WorkItemQueryView } from "@/features/work-items/workItemViewsStorage";
import {
  PipelinesView,
  WorkItemSearch,
  WorkItemViewsPanel,
  MyWorkItemsPanel,
  OrganizationSettings,
  SetupPanel,
  PullRequestSearch,
  MyPullRequestsGrid,
  CrossOrgSummaryView,
  NotificationsView,
  InboxView,
} from "./lazyViews";
import type { View, ExternalSearchRequest } from "./types";

export interface AppContentProps extends Pick<UseQueryResult, "isLoading" | "isError" | "error" | "refetch"> {
  activeView: View;
  organizations: Organization[];
  pullRequestSearchRequest: ExternalSearchRequest | null;
  workItemSearchRequest: ExternalSearchRequest | null;
  myReviewsSelectRequest: MyReviewsSelectRequest | null;
  selectedWorkItemViewRequestId: string | null;
  onPullRequestSearchHandled: () => void;
  onWorkItemSearchHandled: () => void;
  onMyReviewsSelectHandled: () => void;
  onSelectedViewChange: (id: string | null) => void;
  onSelectedViewRequestHandled: () => void;
  workItemNavViews: WorkItemQueryView[];
  setWorkItemNavViews: Dispatch<SetStateAction<WorkItemQueryView[]>>;
  onOpenSettings: () => void;
  onOpenPullRequest: (query: string, organizationId?: string) => void;
  onOpenView: (view: "pipelines" | "settings" | "myReviews" | "myWorkItems") => void;
}

export const AppContent = memo(function AppContent({
  activeView,
  organizations,
  isLoading, isError, error, refetch,
  pullRequestSearchRequest,
  workItemSearchRequest,
  myReviewsSelectRequest,
  selectedWorkItemViewRequestId,
  onPullRequestSearchHandled,
  onWorkItemSearchHandled,
  onMyReviewsSelectHandled,
  onSelectedViewChange,
  onSelectedViewRequestHandled,
  workItemNavViews,
  setWorkItemNavViews,
  onOpenSettings,
  onOpenPullRequest,
  onOpenView,
}: AppContentProps) {
  // A run opened from another view (the Inbox); the Pipelines view shows it once mounted.
  const [pipelineRunRequest, setPipelineRunRequest] = useState<NavigatePipelineRunDetail | null>(null);
  const clearPipelineRunRequest = useCallback(() => setPipelineRunRequest(null), []);
  useEffect(() => {
    const onNavigate = (event: Event) => {
      setPipelineRunRequest((event as CustomEvent<NavigatePipelineRunDetail>).detail);
      onOpenView("pipelines");
    };
    window.addEventListener(NAVIGATE_PIPELINE_RUN_EVENT, onNavigate);
    return () => window.removeEventListener(NAVIGATE_PIPELINE_RUN_EVENT, onNavigate);
  }, [onOpenView]);
  return (
    <section
      data-focus-pane="view"
      tabIndex={-1}
      onKeyDownCapture={handlePaneFocusKey}
      className={`flex min-h-0 flex-1 flex-col outline-none ${
        activeView === "settings" || organizations.length === 0
          ? "overflow-auto px-3 py-3 lg:px-5"
          : "overflow-hidden"
      }`}
    >
      <AppErrorBoundary key={activeView} compact>
      <Suspense fallback={<LoadingState />}>
        {isLoading ? (
          <LoadingState />
        ) : isError ? (
          <ErrorState
            message={commandErrorMessage(error)}
            onRetry={() => void refetch()}
            onOpenSettings={onOpenSettings}
          />
        ) : activeView === "pullRequestSearch" ? (
          <PullRequestSearch
            externalSearch={pullRequestSearchRequest}
            onExternalSearchHandled={onPullRequestSearchHandled}
          />
        ) : activeView === "myReviews" ? (
          <MyReviewsGrid
            selectRequest={myReviewsSelectRequest}
            onSelectRequestHandled={onMyReviewsSelectHandled}
          />
        ) : activeView === "myPullRequests" ? (
          <MyPullRequestsGrid />
        ) : activeView === "workItems" ? (
          <WorkItemSearch
            externalSearch={workItemSearchRequest}
            onExternalSearchHandled={onWorkItemSearchHandled}
          />
        ) : activeView === "myWorkItems" ? (
          <MyWorkItemsPanel />
        ) : activeView === "workItemViews" ? (
          <WorkItemViewsPanel
            selectedViewRequestId={selectedWorkItemViewRequestId}
            onSelectedViewChange={onSelectedViewChange}
            onSelectedViewRequestHandled={onSelectedViewRequestHandled}
            views={workItemNavViews}
            setViews={setWorkItemNavViews}
          />
        ) : activeView === "pipelines" ? (
          <PipelinesView runRequest={pipelineRunRequest} onRunRequestHandled={clearPipelineRunRequest} />
        ) : activeView === "inbox" ? (
          <InboxView />
        ) : activeView === "notifications" ? (
          <NotificationsView onOpenPullRequest={onOpenPullRequest} onOpenView={onOpenView} />
        ) : activeView === "crossOrgSummary" ? (
          <CrossOrgSummaryView onOpenView={onOpenView} />
        ) : organizations.length === 0 ? (
          <SetupPanel />
        ) : (
          <OrganizationSettings organizations={organizations} />
        )}
      </Suspense>
      </AppErrorBoundary>
    </section>
  );
});
