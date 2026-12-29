import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  addPullRequestLabel,
  addPullRequestReviewer,
  commandErrorMessage,
  prLocator,
  removePullRequestLabel,
  removePullRequestReviewer,
  setPullRequestReviewerRequired,
  type PrLabel,
  type PrLocatorInput,
  type PrReviewer,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { useConfirm } from "@/components/ConfirmDialog";
import { pushToast } from "@/lib/toast";
import { useLatestRef } from "@/lib/useLatestRef";
import type { AddReviewerRequest } from "./PrReviewerAdder";

/**
 * Changes the reviewers and labels of a pull request. An error is kept only while the PR it happened on is shown.
 * With `isErrorVisible`, an error that has nowhere to show becomes a toast.
 */
export function usePrReviewerActions(pr: ReviewPullRequestSummary | null, isErrorVisible?: () => boolean) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const key = pr ? `${pr.organizationId}:${pr.repositoryId}:${pr.pullRequestId}` : null;
  const current = useLatestRef(key);
  useEffect(() => setError(null), [key]);
  const isShown = (target: PrLocatorInput) =>
    `${target.organizationId}:${target.repositoryId}:${target.pullRequestId}` === current.current;

  const handlers = {
    onSuccess: (_data: unknown, target: PrLocatorInput) => {
      if (isShown(target)) setError(null);
      void queryClient.invalidateQueries({
        queryKey: ["prReview", target.organizationId, target.repositoryId, target.pullRequestId],
      });
      void queryClient.invalidateQueries({ queryKey: ["myReviews", target.organizationId] });
      void queryClient.invalidateQueries({ queryKey: ["myCreatedPullRequests", target.organizationId] });
    },
    onError: (failure: unknown, target: PrLocatorInput) => {
      const message = commandErrorMessage(failure);
      if (isErrorVisible && !(isShown(target) && isErrorVisible())) {
        pushToast(`Reviewers of !${target.pullRequestId} were not changed. ${message}`);
      } else if (isShown(target)) setError(message);
    },
  };
  const required = useMutation({ mutationFn: setPullRequestReviewerRequired, ...handlers });
  const removal = useMutation({ mutationFn: removePullRequestReviewer, ...handlers });
  const addition = useMutation({ mutationFn: addPullRequestReviewer, ...handlers });
  const labelAddition = useMutation({ mutationFn: addPullRequestLabel, ...handlers });
  const labelRemoval = useMutation({ mutationFn: removePullRequestLabel, ...handlers });
  const { confirm, dialogProps: removalDialogProps } = useConfirm();

  return {
    error,
    busy: [required, removal, addition, labelAddition, labelRemoval].some((mutation) => mutation.isPending),
    removalDialogProps,
    /** GitHub has no required reviewers on a pull request. */
    canSetRequired: !!pr && !pr.organizationId.startsWith("github:"),
    addReviewer: (request: AddReviewerRequest) => {
      if (pr) addition.mutate({ ...prLocator(pr), ...request });
    },
    toggleRequired: (reviewer: PrReviewer) => {
      if (pr && reviewer.id) required.mutate({ ...prLocator(pr), reviewerId: reviewer.id, isRequired: !reviewer.isRequired });
    },
    /** Asks first. */
    removeReviewer: (reviewer: PrReviewer) => {
      if (!pr || !reviewer.id) return;
      const reviewerId = reviewer.id;
      confirm({
        title: "Remove reviewer",
        message: `Remove ${reviewer.displayName} as a reviewer?`,
        confirmLabel: "Remove",
        destructive: true,
        onConfirm: () => removal.mutate({ ...prLocator(pr), reviewerId }),
      });
    },
    addLabel: (name: string) => {
      if (pr) labelAddition.mutate({ ...prLocator(pr), name });
    },
    removeLabel: (label: PrLabel) => {
      if (pr) labelRemoval.mutate({ ...prLocator(pr), labelId: label.id });
    },
  };
}
