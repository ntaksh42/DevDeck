import { useCallback, useMemo, useState } from "react";
import { prLocator, type MentionCandidate, type PrThread, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { fetchWorkItemImageCached } from "@/lib/workItemImageCache";
import { createPrMentionSearch } from "../prMentionSearch";
import { PrThreadCard } from "../PrThreadCard";
import type { usePrReviewActions } from "../usePrReviewActions";

type Actions = ReturnType<typeof usePrReviewActions>;

/** Picks the primary thread on a line: prefers an active thread, else the first thread. */
export function pickLineThread(threadsOnLine: PrThread[] | undefined): PrThread | null {
  if (!threadsOnLine || threadsOnLine.length === 0) return null;
  return threadsOnLine.find((thread) => !thread.isResolved) ?? threadsOnLine[0] ?? null;
}

/** Builds the thread card the diff shows under a line, wired to the PR's actions. */
export function usePrDiffThreadRenderer(
  pr: ReviewPullRequestSummary,
  actions: Actions,
  participants?: MentionCandidate[],
  onReturnFocus?: () => void,
) {
  const { commentMutation, statusMutation, likeMutation, editMutation, deleteMutation } = actions;
  const [replySignal, setReplySignal] = useState<{ threadId: number; seq: number } | null>(null);
  const mentionSearch = useMemo(
    () => createPrMentionSearch(pr.organizationId, participants),
    [pr.organizationId, participants],
  );
  const resolveImageSource = useCallback(
    (url: string) => fetchWorkItemImageCached({ organizationId: pr.organizationId, url }),
    [pr.organizationId],
  );
  const imageTarget = pr.webUrl?.includes("/_git/")
    ? {
        organizationId: pr.organizationId,
        projectId: pr.projectId,
        pr: { repositoryId: pr.repositoryId, pullRequestId: pr.pullRequestId },
      }
    : undefined;

  const toggleThreadStatus = (thread: PrThread) =>
    statusMutation.mutate({
      ...prLocator(pr),
      threadId: thread.id,
      status: thread.isResolved ? "active" : "fixed",
    });

  const requestReply = (thread: PrThread) =>
    setReplySignal((prev) => ({ threadId: thread.id, seq: (prev?.seq ?? 0) + 1 }));

  const returnFocus =
    onReturnFocus ?? (() => document.querySelector<HTMLElement>("[data-diff-review]")?.focus());

  const renderThread = (thread: PrThread) => (
    <PrThreadCard
      thread={thread}
      busy={commentMutation.isPending || statusMutation.isPending || likeMutation.isPending}
      showFilePath={false}
      onReturnFocus={returnFocus}
      mentionSearch={mentionSearch}
      imageTarget={imageTarget}
      resolveImageSource={resolveImageSource}
      baseUrl={pr.webUrl}
      organizationId={pr.organizationId}
      replyRequest={replySignal?.threadId === thread.id ? replySignal.seq : 0}
      onReply={(content) =>
        commentMutation.mutateAsync({ ...prLocator(pr), threadId: thread.id, content }).then(() => undefined)
      }
      onToggleStatus={() => toggleThreadStatus(thread)}
      onSetStatus={(status) =>
        statusMutation.mutate({
          ...prLocator(pr),
          threadId: thread.id,
          status,
        })
      }
      onToggleLike={(commentId, liked) =>
        likeMutation.mutate({
          ...prLocator(pr),
          threadId: thread.id,
          commentId,
          liked,
        })
      }
      onEditComment={(commentId, content) =>
        editMutation
          .mutateAsync({ ...prLocator(pr), threadId: thread.id, commentId, content })
          .then(() => undefined)
      }
      onDeleteComment={(commentId) =>
        deleteMutation.mutateAsync({ ...prLocator(pr), threadId: thread.id, commentId }).then(() => undefined)
      }
    />
  );
  return { renderThread, mentionSearch, imageTarget, requestReply, toggleThreadStatus };
}
