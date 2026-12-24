import { useEffect, useMemo } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addWorkItemComment,
  commandErrorMessage,
  getPullRequestReview,
  getWorkItemPreview,
  listPullRequestWorkItems,
  postPullRequestComment,
  prLocator,
  setPullRequestThreadStatus,
  type PrLocatorInput,
  type PrThread,
  type PullRequestReview,
  type WorkItemPreview,
} from "@/lib/azdoCommands";
import { whenSettled } from "@/lib/settledFetch";
import { workItemQueryKeys } from "@/features/work-items/queryKeys";
import { isPullRequestItem, isWorkItemItem, type InboxEntry, type InboxLink } from "./inboxPresentation";
import {
  pullRequestInboxLinks,
  pullRequestWorkItemIds,
  workItemInboxLinks,
  type LinkedWorkItem,
} from "./inboxLinks";

/** Titles are looked up for this many linked work items; the rest are listed by number. */
const LINKED_TITLE_LIMIT = 8;

export type InboxDetail = {
  review: PullRequestReview | null;
  thread: PrThread | null;
  workItem: WorkItemPreview | null;
  links: InboxLink[];
  isLoading: boolean;
  error: string | null;
  busy: boolean;
  reply: (content: string) => Promise<void>;
  setResolved: (resolved: boolean) => Promise<void>;
  commentOnWorkItem: (markdown: string) => Promise<void>;
};

/**
 * Loads what the preview of one Inbox entry needs (the pull request and its
 * thread, or the work item with its comments) and exposes the actions that
 * handle it. PR data shares the My Reviews review cache.
 */
export function useInboxDetail(item: InboxEntry | null): InboxDetail {
  const queryClient = useQueryClient();
  const isPr = !!item && isPullRequestItem(item);
  const isWorkItem = !!item && isWorkItemItem(item);
  const locator = item
    ? prLocator({
        organizationId: item.organizationId,
        projectId: item.projectId,
        repositoryId: item.repositoryId,
        pullRequestId: item.subjectId,
      })
    : null;

  const reviewQuery = useQuery({
    queryKey: ["prReview", item?.organizationId, item?.repositoryId, item?.subjectId],
    queryFn: async (context) => {
      await whenSettled({ list: "inbox", id: item?.id }, context);
      return getPullRequestReview(locator as NonNullable<typeof locator>);
    },
    enabled: isPr,
    staleTime: 60_000,
  });
  const review = isPr ? (reviewQuery.data ?? null) : null;
  const thread: PrThread | null = useMemo(
    () => review?.threads.find((candidate) => candidate.id === item?.threadId) ?? null,
    [review, item?.threadId],
  );

  const workItemQuery = useQuery({
    queryKey: ["inboxWorkItem", item?.organizationId, item?.projectId, item?.subjectId],
    queryFn: async (context) => {
      await whenSettled({ list: "inbox", id: item?.id }, context);
      return getWorkItemPreview({
        organizationId: item?.organizationId,
        projectId: item?.projectId ?? "",
        workItemId: item?.subjectId ?? 0,
      });
    },
    enabled: isWorkItem,
    staleTime: 30_000,
  });
  const workItem = isWorkItem ? (workItemQuery.data ?? null) : null;

  // Work items on the PR's Development section (same cache as the PR's linked-items tab).
  const prWorkItemsQuery = useQuery({
    queryKey: ["prWorkItems", item?.organizationId, item?.repositoryId, item?.subjectId],
    queryFn: async (context) => {
      await whenSettled({ list: "inbox", id: item?.id }, context);
      return listPullRequestWorkItems(locator as NonNullable<typeof locator>);
    },
    enabled: isPr,
    staleTime: 60_000,
  });
  const linkedIds = useMemo(
    () => (isPr ? pullRequestWorkItemIds(prWorkItemsQuery.data ?? [], review?.description) : []),
    [isPr, prWorkItemsQuery.data, review?.description],
  );
  const linkedPreviews = useQueries({
    queries: linkedIds.slice(0, LINKED_TITLE_LIMIT).map((id) => ({
      queryKey: workItemQueryKeys.preview(item?.organizationId, item?.projectId, id, ""),
      queryFn: () =>
        getWorkItemPreview({ organizationId: item?.organizationId, projectId: item?.projectId ?? "", workItemId: id }),
      staleTime: 30_000,
    })),
  });

  // Fixed-length deps: the lookups' results as one string (the query array is new every render).
  const linkedSignature = JSON.stringify(
    linkedPreviews.map((query) => [query.data?.title ?? null, query.data?.state ?? null]),
  );
  const linked: LinkedWorkItem[] = useMemo(() => {
    const looked: [string | null, string | null][] = JSON.parse(linkedSignature);
    return linkedIds.map((id, index) => ({ id, title: looked[index]?.[0] ?? null, state: looked[index]?.[1] ?? null }));
  }, [linkedIds, linkedSignature]);

  const links: InboxLink[] = useMemo(() => {
    if (!item) return [];
    return isPr ? pullRequestInboxLinks(item, review, thread, linked) : workItemInboxLinks(item, workItem);
  }, [item, isPr, review, thread, workItem, linked]);

  function invalidateReview(_data: unknown, target: PrLocatorInput) {
    void queryClient.invalidateQueries({
      queryKey: ["prReview", target.organizationId, target.repositoryId, target.pullRequestId],
    });
    void queryClient.invalidateQueries({ queryKey: ["myReviews", target.organizationId] });
  }

  const replyMutation = useMutation({ mutationFn: postPullRequestComment, onSuccess: invalidateReview });
  const statusMutation = useMutation({
    mutationFn: setPullRequestThreadStatus,
    onSuccess: invalidateReview,
  });
  const commentMutation = useMutation({
    mutationFn: addWorkItemComment,
    onSuccess: (_data, target) => {
      void queryClient.invalidateQueries({
        queryKey: ["inboxWorkItem", target.organizationId, target.projectId, target.workItemId],
      });
    },
  });
  // A failed reply / resolve / comment belongs to the item it was made on.
  const itemId = item?.id;
  useEffect(() => {
    replyMutation.reset();
    statusMutation.reset();
    commentMutation.reset();
  }, [itemId]); // eslint-disable-line react-hooks/exhaustive-deps
  const mutationError =
    replyMutation.error ??
    statusMutation.error ??
    commentMutation.error;
  const loadError = isPr
    ? reviewQuery.isError
      ? reviewQuery.error
      : null
    : isWorkItem && workItemQuery.isError
      ? workItemQuery.error
      : null;

  return {
    review,
    thread,
    workItem,
    links,
    isLoading: (isPr && reviewQuery.isLoading) || (isWorkItem && workItemQuery.isLoading),
    error: loadError
      ? commandErrorMessage(loadError)
      : mutationError
        ? commandErrorMessage(mutationError)
        : null,
    busy:
      replyMutation.isPending ||
      statusMutation.isPending ||
      commentMutation.isPending,
    async reply(content) {
      if (!item || !locator) return;
      await replyMutation.mutateAsync({ ...locator, threadId: item.threadId, content });
    },
    async setResolved(resolved) {
      if (!item || !locator) return;
      await statusMutation.mutateAsync({
        ...locator,
        threadId: item.threadId,
        status: resolved ? "closed" : "active",
      });
    },
    async commentOnWorkItem(markdown) {
      if (!item) return;
      await commentMutation.mutateAsync({
        organizationId: item.organizationId,
        projectId: item.projectId,
        workItemId: item.subjectId,
        markdown,
      });
    },
  };
}
