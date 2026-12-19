import { useCallback, useMemo } from "react";
import { prLocator, type MentionCandidate, type PrThread, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { fetchWorkItemImageCached } from "@/lib/workItemImageCache";
import { createPrMentionSearch } from "../prMentionSearch";
import { PrThreadCard } from "../PrThreadCard";
import type { usePrReviewActions } from "../usePrReviewActions";

type Actions = ReturnType<typeof usePrReviewActions>;

/** Builds the thread card the diff shows under a line, wired to the PR's actions. */
export function usePrDiffThreadRenderer(
  pr: ReviewPullRequestSummary,
  actions: Actions,
  participants?: MentionCandidate[],
) {
  const { commentMutation, statusMutation, likeMutation, editMutation, deleteMutation } = actions;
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

  const renderThread = (thread: PrThread) => (
    <PrThreadCard
      thread={thread}
      busy={commentMutation.isPending || statusMutation.isPending || likeMutation.isPending}
      showFilePath={false}
      // The default goes to the preview, which is underneath this review.
      onReturnFocus={() => document.querySelector<HTMLElement>("[data-diff-review]")?.focus()}
      mentionSearch={mentionSearch}
      imageTarget={imageTarget}
      resolveImageSource={resolveImageSource}
      baseUrl={pr.webUrl}
      organizationId={pr.organizationId}
      onReply={(content) =>
        commentMutation.mutateAsync({ ...prLocator(pr), threadId: thread.id, content }).then(() => undefined)
      }
      onToggleStatus={() =>
        statusMutation.mutate({
          ...prLocator(pr),
          threadId: thread.id,
          status: thread.isResolved ? "active" : "fixed",
        })
      }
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
  return { renderThread, mentionSearch, imageTarget };
}
