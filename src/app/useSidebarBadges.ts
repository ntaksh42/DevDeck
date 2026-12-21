import { useEffect, useMemo, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import {
  getUnreadNotificationsCount,
  listMyCreatedPullRequests,
  listMyReviewPullRequests,
  listMyWorkItems,
  listPipelineApprovals,
} from "@/lib/azdoCommands";
import type { NavBadgeTone } from "@/components/Nav";
import {
  loadPipelineSubscriptions,
  PIPELINE_SUBSCRIPTIONS_CHANGED_EVENT,
} from "@/features/pipelines/pipelineSubscriptionsStorage";

export type SidebarBadges = ReturnType<typeof useSidebarBadges>;

/** Count badges for the sidebar navigation items. */
export function useSidebarBadges(badgeOrganizationId: string) {
  const myReviewsCountQuery = useQuery({
    queryKey: ["myReviews", badgeOrganizationId],
    queryFn: () => listMyReviewPullRequests({ organizationId: badgeOrganizationId }),
    enabled: !!badgeOrganizationId,
    staleTime: 5 * 60_000,
  });
  const myCreatedCountQuery = useQuery({
    queryKey: ["myCreatedPullRequests", badgeOrganizationId],
    queryFn: () => listMyCreatedPullRequests({ organizationId: badgeOrganizationId }),
    enabled: !!badgeOrganizationId,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const myWorkItemsCountQuery = useQuery({
    queryKey: ["myWorkItems", badgeOrganizationId],
    queryFn: () => listMyWorkItems({ organizationId: badgeOrganizationId }),
    enabled: !!badgeOrganizationId,
    staleTime: 5 * 60_000,
  });
  // My Reviews badge counts PRs still awaiting my vote (the actionable inbox).
  const myReviewsBadge = myReviewsCountQuery.data
    ? myReviewsCountQuery.data.filter((pr) => pr.myVote === 0 && !pr.isDraft).length
    : null;
  const myPullRequestsBadge = myCreatedCountQuery.data
    ? myCreatedCountQuery.data.pullRequests.filter((pr) => !pr.isDraft).length
    : null;
  const myWorkItemsBadge = myWorkItemsCountQuery.data?.length ?? null;

  // The notifications badge is cross-org, so it stays enabled independent of
  // the active connection (unlike the badges above).
  const notificationsUnreadQuery = useQuery({
    queryKey: ["notifications", "unreadCount"],
    queryFn: getUnreadNotificationsCount,
    staleTime: 30_000,
  });
  const notificationsBadge = notificationsUnreadQuery.data ?? null;

  // Pipelines: count pending manual approvals across watched projects for the active org.
  const [subscriptionsRevision, setSubscriptionsRevision] = useState(0);
  useEffect(() => {
    const bump = () => setSubscriptionsRevision((n) => n + 1);
    window.addEventListener(PIPELINE_SUBSCRIPTIONS_CHANGED_EVENT, bump);
    window.addEventListener("storage", bump);
    return () => {
      window.removeEventListener(PIPELINE_SUBSCRIPTIONS_CHANGED_EVENT, bump);
      window.removeEventListener("storage", bump);
    };
  }, []);
  const watchedProjects = useMemo(() => {
    if (!badgeOrganizationId) return [];
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const sub of loadPipelineSubscriptions()) {
      if (sub.organizationId !== badgeOrganizationId || seen.has(sub.projectId)) continue;
      seen.add(sub.projectId);
      ids.push(sub.projectId);
    }
    return ids;
    // subscriptionsRevision triggers reload after watch/unwatch updates localStorage.
  }, [badgeOrganizationId, subscriptionsRevision]);
  const approvalQueries = useQueries({
    queries: watchedProjects.map((projectId) => ({
      queryKey: ["pipelineApprovals", badgeOrganizationId, projectId] as const,
      queryFn: () => listPipelineApprovals({ organizationId: badgeOrganizationId, projectId }),
      staleTime: 30_000,
      refetchInterval: 60_000,
      retry: false,
    })),
  });
  const pendingApprovalsCount = approvalQueries.reduce(
    (sum, query) => sum + (query.data?.length ?? 0),
    0,
  );
  const pipelinesBadge = pendingApprovalsCount > 0 ? pendingApprovalsCount : null;
  const pipelinesBadgeTone: NavBadgeTone = pendingApprovalsCount > 0 ? "alert" : "neutral";

  return {
    myReviewsBadge,
    myPullRequestsBadge,
    myWorkItemsBadge,
    notificationsBadge,
    pipelinesBadge,
    pipelinesBadgeTone,
  };
}
