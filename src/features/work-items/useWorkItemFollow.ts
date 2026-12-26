import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  commandErrorMessage,
  followWorkItem,
  listFollowedWorkItems,
  unfollowWorkItem,
  type WorkItemPreview,
} from '@/lib/azdoCommands';
import { pushToast } from '@/lib/toast';
import { workItemQueryKeys } from './queryKeys';

/**
 * Tracks the local follow ("watch") state for the currently previewed work
 * item and exposes a toggle. Follow state lives in the SQLite-backed
 * watchlist (see `follow_work_item` / issue #304), not on the work item
 * itself, so it is fetched as a separate query and matched by id.
 */
export function useWorkItemFollow(preview: WorkItemPreview | null) {
  const queryClient = useQueryClient();
  const organizationId = preview?.organizationId;

  const followsQuery = useQuery({
    queryKey: workItemQueryKeys.follows(organizationId),
    queryFn: () => listFollowedWorkItems({ organizationId }),
    enabled: !!organizationId,
    staleTime: 60_000,
  });

  const isFollowed = useMemo(
    () => !!preview && (followsQuery.data ?? []).some((item) => item.id === preview.id),
    [followsQuery.data, preview],
  );

  function invalidate(_result: void, input: { organizationId?: string }) {
    void queryClient.invalidateQueries({ queryKey: workItemQueryKeys.follows(input.organizationId) });
  }

  const onError = (error: unknown) => pushToast(`Could not update the watchlist: ${commandErrorMessage(error)}`);

  const followMutation = useMutation({
    mutationFn: followWorkItem,
    onSuccess: invalidate,
    onError,
  });

  const unfollowMutation = useMutation({
    mutationFn: unfollowWorkItem,
    onSuccess: invalidate,
    onError,
  });

  function toggleFollow() {
    if (!preview) return;
    const target = { organizationId: preview.organizationId, workItemId: preview.id };
    if (isFollowed) {
      unfollowMutation.mutate(target);
    } else {
      followMutation.mutate({
        ...target,
        projectId: preview.projectId,
        projectName: preview.projectName,
        title: preview.title,
        workItemType: preview.workItemType,
        state: preview.state,
        assignedTo: preview.assignedTo,
        webUrl: preview.webUrl,
      });
    }
  }

  return {
    isFollowed,
    toggleFollow,
    pending: followMutation.isPending || unfollowMutation.isPending,
  };
}
