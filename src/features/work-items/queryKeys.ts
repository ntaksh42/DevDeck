import type { QueryClient } from '@tanstack/react-query';

type WorkItemQueryViewKeyInput = {
  organizationId?: string;
  viewId?: string | null;
  projectId?: string | null;
  wiql?: string | null;
  limit?: number | null;
  extraFieldsSignature?: string;
};

export const workItemQueryKeys = {
  inboxReferencesRoot: () => ["inboxReferences"] as const,
  /** Work items named in an Inbox conversation. */
  inboxReferences: (organizationId: string | undefined, ids: number[]) => ["inboxReferences", organizationId, ids.join(",")] as const,
  myItems: (organizationId?: string) => ['myWorkItems', organizationId] as const,
  myItemsRoot: () => ['myWorkItems'] as const,
  projects: (organizationId?: string) => ['wiViewProjects', organizationId] as const,
  searchProjects: (organizationId?: string) => ['wiRepositories', organizationId] as const,
  savedQuery: (
    organizationId?: string,
    projectId?: string | null,
    queryId?: string | null,
  ) => ['savedQuery', organizationId, projectId, queryId] as const,
  projectQueries: (organizationId?: string, projectId?: string | null) =>
    ['workItemProjectQueries', organizationId, projectId] as const,
  queryCount: ({
    organizationId,
    viewId,
    projectId,
    wiql,
    limit,
  }: WorkItemQueryViewKeyInput) =>
    ['workItemQueryCount', organizationId, viewId, projectId, wiql, limit] as const,
  queryCountRoot: (organizationId?: string) =>
    organizationId
      ? (['workItemQueryCount', organizationId] as const)
      : (['workItemQueryCount'] as const),
  queryView: ({
    organizationId,
    viewId,
    projectId,
    wiql,
    limit,
    extraFieldsSignature,
  }: WorkItemQueryViewKeyInput) =>
    [
      'workItemQueryView',
      organizationId,
      viewId,
      projectId,
      wiql,
      limit,
      extraFieldsSignature ?? '',
    ] as const,
  /** Last persisted result of a view query; see `getCachedWorkItemQuery`. */
  queryViewCache: ({
    organizationId,
    projectId,
    wiql,
    limit,
    extraFieldsSignature,
  }: WorkItemQueryViewKeyInput) =>
    [
      'workItemQueryViewCache',
      organizationId,
      projectId,
      wiql,
      limit,
      extraFieldsSignature ?? '',
    ] as const,
  queryViewRoot: (organizationId?: string) =>
    organizationId
      ? (['workItemQueryView', organizationId] as const)
      : (['workItemQueryView'] as const),
  preview: (
    organizationId?: string,
    projectId?: string,
    workItemId?: number,
    customFieldsSignature?: string,
  ) =>
    ['workItemPreview', organizationId, projectId, workItemId, customFieldsSignature] as const,
  linkedPullRequest: (
    organizationId: string,
    pullRequestId: number,
    includeComments: boolean,
  ) => ['linkedPullRequest', organizationId, pullRequestId, includeComments] as const,
  previewRoot: () => ['workItemPreview'] as const,
  updates: (
    organizationId?: string,
    projectId?: string,
    workItemId?: number,
  ) => ['workItemUpdates', organizationId, projectId, workItemId] as const,
  updatesRoot: () => ['workItemUpdates'] as const,
  typeStates: (
    organizationId?: string,
    projectId?: string,
    workItemType?: string | null,
  ) => ['workItemTypeStates', organizationId, projectId, workItemType] as const,
  fieldAllowedValues: (
    organizationId?: string,
    projectId?: string,
    workItemType?: string | null,
    fieldReferenceName?: string | null,
  ) =>
    [
      'workItemFieldAllowedValues',
      organizationId,
      projectId,
      workItemType,
      fieldReferenceName,
    ] as const,
  fields: (organizationId?: string, projectId?: string | null) =>
    ['workItemFields', organizationId, projectId] as const,
  mentions: (
    organizationId?: string,
    projectId?: string,
    workItemId?: number,
    query?: string,
  ) => ['workItemMentions', organizationId, projectId, workItemId, query] as const,
  assignees: (
    organizationId?: string,
    projectId?: string,
    workItemId?: number,
    query?: string,
  ) => ['workItemAssignees', organizationId, projectId, workItemId, query] as const,
  assigneesRoot: () => ['workItemAssignees'] as const,
  follows: (organizationId?: string) => ['workItemFollows', organizationId] as const,
  followsRoot: () => ['workItemFollows'] as const,
};

export function invalidateWorkItemQueryViews(
  queryClient: QueryClient,
  organizationId?: string,
  refetchType: "active" | "none" = "active",
): void {
  void queryClient.invalidateQueries({
    queryKey: workItemQueryKeys.queryViewRoot(organizationId),
    refetchType,
  });
  void queryClient.invalidateQueries({
    queryKey: workItemQueryKeys.queryCountRoot(organizationId),
    refetchType,
  });
}

export function invalidateWorkItemSnoozeCaches(queryClient: QueryClient, organizationId: string): void {
  void queryClient.invalidateQueries({ queryKey: workItemQueryKeys.myItems(organizationId) });
  void queryClient.invalidateQueries({ queryKey: workItemQueryKeys.queryCountRoot(organizationId) });
}

export function invalidateWorkItemMutationCaches(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: workItemQueryKeys.myItemsRoot() });
  void queryClient.invalidateQueries({ queryKey: workItemQueryKeys.followsRoot() });
  invalidateWorkItemQueryViews(queryClient);
  void queryClient.invalidateQueries({ queryKey: workItemQueryKeys.previewRoot() });
  void queryClient.invalidateQueries({ queryKey: workItemQueryKeys.assigneesRoot() });
  // Field edits and comments both add revisions, so the History section would
  // otherwise keep serving its cached (pre-mutation) list until it goes stale.
  void queryClient.invalidateQueries({ queryKey: workItemQueryKeys.updatesRoot() });
  void queryClient.invalidateQueries({ queryKey: workItemQueryKeys.inboxReferencesRoot() });
}
