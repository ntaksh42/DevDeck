import { useEffect, useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addWorkItemComment,
  commandErrorMessage,
  getPipelineRun,
  getPullRequestReview,
  listPullRequestWorkItems,
  postPullRequestComment,
  prLocator,
  setPullRequestThreadStatus,
  type PrLocatorInput,
  type PipelineRunDetail,
  type PrThread,
  type PullRequestReview,
  type WorkItemPreview,
} from "@/lib/azdoCommands";
import { whenSettled } from "@/lib/settledFetch";
import { pushToast } from "@/lib/toast";
import { workItemQueryKeys } from "@/features/work-items/queryKeys";
import { loadWorkItemPreview } from "@/features/work-items/loadWorkItemPreview";
import { useLinkedWorkItemSummaries } from "@/features/pull-requests/useLinkedWorkItemSummaries";
import { isPipelineItem, isPullRequestItem, isWorkItemItem, type InboxEntry, type InboxLink } from "./inboxPresentation";
import {
  pullRequestInboxLinks,
  pullRequestWorkItemIds,
  workItemInboxLinks,
  type LinkedWorkItem,
} from "./inboxLinks";

export type InboxDetail = {
  review: PullRequestReview | null;
  thread: PrThread | null;
  workItem: WorkItemPreview | null;
  /** The failed run of a pipeline item. */
  run: PipelineRunDetail | null;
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
  const isPipeline = !!item && isPipelineItem(item);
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
      return loadWorkItemPreview(queryClient, context.queryKey, {
        organizationId: item?.organizationId,
        projectId: item?.projectId ?? "",
        workItemId: item?.subjectId ?? 0,
      });
    },
    enabled: isWorkItem,
    staleTime: 30_000,
  });
  const workItem = isWorkItem ? (workItemQuery.data ?? null) : null;

  // Same cache as the Pipelines view.
  const runQuery = useQuery({
    queryKey: ["pipelineRun", item?.organizationId, item?.projectId, item?.commentId],
    queryFn: async (context) => {
      await whenSettled({ list: "inbox", id: item?.id }, context);
      return getPipelineRun({
        organizationId: item?.organizationId,
        projectId: item?.projectId ?? "",
        buildId: item?.commentId ?? 0,
      });
    },
    enabled: isPipeline,
    staleTime: 60_000,
  });
  const run = isPipeline ? (runQuery.data ?? null) : null;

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
  const { byId } = useLinkedWorkItemSummaries(item?.organizationId, linkedIds);
  // Fixed-length deps: the titles and states as one string (the map is new every render).
  const linkedSignature = JSON.stringify(linkedIds.map((id) => [byId.get(id)?.title ?? null, byId.get(id)?.state ?? null]));
  const linked: LinkedWorkItem[] = useMemo(() => {
    const looked: [string | null, string | null][] = JSON.parse(linkedSignature);
    return linkedIds.map((id, index) => ({ id, title: looked[index]?.[0] ?? null, state: looked[index]?.[1] ?? null }));
  }, [linkedIds, linkedSignature]);

  const links: InboxLink[] = useMemo(() => {
    if (!item) return [];
    return isPr ? pullRequestInboxLinks(item, review, thread, linked) : workItemInboxLinks(item, workItem);
  }, [item, isPr, review, thread, workItem, linked]);

  /** Refreshes the pull request a write went to, which may no longer be the open one. */
  function invalidateReview(target: PrLocatorInput) {
    void queryClient.invalidateQueries({
      queryKey: ["prReview", target.organizationId, target.repositoryId, target.pullRequestId],
    });
    void queryClient.invalidateQueries({ queryKey: ["myReviews", target.organizationId] });
  }
  async function postReply(input: Parameters<typeof postPullRequestComment>[0]) {
    await postPullRequestComment(input);
    invalidateReview(input);
  }
  async function putStatus(input: Parameters<typeof setPullRequestThreadStatus>[0]) {
    await setPullRequestThreadStatus(input);
    invalidateReview(input);
  }
  async function postWorkItemComment(input: Parameters<typeof addWorkItemComment>[0]) {
    await addWorkItemComment(input);
    void queryClient.invalidateQueries({
      queryKey: ["inboxWorkItem", input.organizationId, input.projectId, input.workItemId],
    });
    // The Work Items views show the same comments from their own preview cache.
    void queryClient.invalidateQueries({ queryKey: workItemQueryKeys.previewRoot() });
  }

  const replyMutation = useMutation({ mutationFn: postReply });
  const statusMutation = useMutation({ mutationFn: putStatus });
  const commentMutation = useMutation({ mutationFn: postWorkItemComment });
  // A failed reply / resolve / comment belongs to the item it was made on.
  const itemId = item?.id;
  useEffect(() => {
    replyMutation.reset();
    statusMutation.reset();
    commentMutation.reset();
  }, [itemId]); // eslint-disable-line react-hooks/exhaustive-deps
  const openItemId = useRef<number | null>(null);
  useEffect(() => {
    openItemId.current = itemId ?? null;
    return () => {
      openItemId.current = null;
    };
  }, [itemId]);

  /**
   * A failure shows in the preview while its item is open. Once the user has
   * moved on (another item, another view) only a toast can report it; Retry
   * sends the same request again, because the reply box and its text are gone.
   * A request made after moving on skips the mutation, whose error and busy
   * state belong to the item now open.
   */
  async function send<Input>(
    what: string,
    mutate: (input: Input) => Promise<void>,
    request: (input: Input) => Promise<void>,
    input: Input,
  ): Promise<void> {
    const isOpen = () => !item || openItemId.current === item.id;
    try {
      await (isOpen() ? mutate(input) : request(input));
    } catch (error) {
      if (item && !isOpen()) {
        const subject = `${isPr ? "!" : "#"}${item.subjectId}`;
        pushToast(`Could not ${what} on ${subject}: ${commandErrorMessage(error)}`, () => {
          void send(what, mutate, request, input).catch(() => undefined);
        });
      }
      throw error;
    }
  }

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
      : isPipeline && runQuery.isError
        ? runQuery.error
        : null;

  return {
    review,
    thread,
    workItem,
    run,
    links,
    isLoading:
      (isPr && reviewQuery.isLoading) || (isWorkItem && workItemQuery.isLoading) || (isPipeline && runQuery.isLoading),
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
      await send("reply", replyMutation.mutateAsync, postReply, { ...locator, threadId: item.threadId, content });
    },
    async setResolved(resolved) {
      if (!item || !locator) return;
      await send(resolved ? "resolve the thread" : "reactivate the thread", statusMutation.mutateAsync, putStatus, {
        ...locator,
        threadId: item.threadId,
        status: resolved ? "closed" : "active",
      });
    },
    async commentOnWorkItem(markdown) {
      if (!item) return;
      await send("comment", commentMutation.mutateAsync, postWorkItemComment, {
        organizationId: item.organizationId,
        projectId: item.projectId,
        workItemId: item.subjectId,
        markdown,
      });
    },
  };
}
