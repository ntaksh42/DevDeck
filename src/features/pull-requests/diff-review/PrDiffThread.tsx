import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { getAppSettings, prLocator, type MentionCandidate, type PrThread, type ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { fetchWorkItemImageCached } from "@/lib/workItemImageCache";
import { createPrMentionSearch } from "../prMentionSearch";
import { PrThreadCard } from "../PrThreadCard";
import { useLatestRef } from "@/lib/useLatestRef";
import type { usePrReviewActions } from "../usePrReviewActions";

type Actions = ReturnType<typeof usePrReviewActions>;

/** Picks the primary thread on a line: prefers an active thread, else the first thread. */
export function pickLineThread(threadsOnLine: PrThread[] | undefined): PrThread | null {
  if (!threadsOnLine || threadsOnLine.length === 0) return null;
  // Negative ids are private notes (reviewNotes), which have no replies or status.
  const threads = threadsOnLine.filter((thread) => thread.id > 0);
  return threads.find((thread) => !thread.isResolved) ?? threads[0] ?? null;
}

/** Builds the thread card the diff shows under a line, wired to the PR's actions. */
export function usePrDiffThreadRenderer(
  pr: ReviewPullRequestSummary,
  actions: Actions,
  participants?: MentionCandidate[],
  onReturnFocus?: () => void,
  folded = false,
) {
  const { commentMutation, statusMutation, likeMutation } = actions;
  const busy = commentMutation.isPending || statusMutation.isPending || likeMutation.isPending;
  const latest = useLatestRef({ ...actions, onReturnFocus });
  const [replySignal, setReplySignal] = useState<{ threadId: number; seq: number; handled: boolean } | null>(null);
  const settingsQuery = useQuery({ queryKey: ["appSettings"], queryFn: getAppSettings, staleTime: 5 * 60_000 });
  const readOnly = settingsQuery.data?.readOnlyValidationModeEnabled ?? false;
  const mentionSearch = useMemo(
    () => createPrMentionSearch(pr.organizationId, participants),
    [pr.organizationId, participants],
  );
  const resolveImageSource = useCallback(
    (url: string) => fetchWorkItemImageCached({ organizationId: pr.organizationId, url }),
    [pr.organizationId],
  );
  const imageTarget = useMemo(() => pr.webUrl?.includes("/_git/")
    ? {
        organizationId: pr.organizationId,
        projectId: pr.projectId,
        pr: { repositoryId: pr.repositoryId, pullRequestId: pr.pullRequestId },
      }
    : undefined, [pr]);

  const setThreadStatus = (thread: PrThread, status: "active" | "fixed") =>
    statusMutation.mutateAsync({ ...prLocator(pr), threadId: thread.id, status });

  const toggleThreadStatus = (thread: PrThread) =>
    statusMutation.mutate({
      ...prLocator(pr),
      threadId: thread.id,
      status: thread.isResolved ? "active" : "fixed",
    });

  const requestReply = (thread: PrThread) =>
    setReplySignal((prev) => ({ threadId: thread.id, seq: (prev?.seq ?? 0) + 1, handled: false }));

  // Changes only with what a card shows: a new one redraws every line of the files on screen.
  const renderThread = useCallback((thread: PrThread, renderSuggestion?: (code: string | null) => ReactNode, returnFocusOverride?: () => void) => {
    const { commentMutation, statusMutation, likeMutation, editMutation, deleteMutation } = latest.current;
    const returnFocus = () => {
      const target = returnFocusOverride ?? latest.current.onReturnFocus;
      if (target) target();
      else document.querySelector<HTMLElement>("[data-diff-review]")?.focus();
    };
    return (
      <PrThreadCard
        draftKey={`reply:${pr.organizationId}:${pr.repositoryId}:${pr.pullRequestId}:${thread.id}`}
        renderSuggestion={renderSuggestion}
        thread={thread}
        folded={folded}
        compact
        busy={busy}
        showFilePath={false}
        onReturnFocus={returnFocus}
        mentionSearch={mentionSearch}
        imageTarget={imageTarget}
        resolveImageSource={resolveImageSource}
        baseUrl={pr.webUrl}
        organizationId={pr.organizationId}
        replyRequest={replySignal?.threadId === thread.id && !replySignal.handled ? replySignal.seq : 0}
        onReplyRequestHandled={(seq) => setReplySignal((prev) => prev?.threadId === thread.id && prev.seq === seq && !prev.handled ? { ...prev, handled: true } : prev)}
        onReply={(content) =>
          commentMutation.mutateAsync({ ...prLocator(pr), threadId: thread.id, content }).then(() => undefined)
        }
        onToggleStatus={() =>
          statusMutation.mutate({ ...prLocator(pr), threadId: thread.id, status: thread.isResolved ? "active" : "fixed" })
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
        workItemTarget={{ organizationId: pr.organizationId, projectId: pr.projectId, readOnly }}
      />
    );
  }, [pr, busy, folded, mentionSearch, imageTarget, resolveImageSource, replySignal, latest, readOnly]);
  return { renderThread, mentionSearch, imageTarget, requestReply, toggleThreadStatus, setThreadStatus };
}
