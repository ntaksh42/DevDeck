import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  commandErrorMessage,
  deletePullRequestComment,
  editPullRequestComment,
  postPullRequestComment,
  prLocator,
  setPullRequestThreadStatus,
  submitPullRequestVote,
  togglePullRequestCommentLike,
  updatePullRequest,
  updatePullRequestDetails,
  type PrLocatorInput,
  type PullRequestAction,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { useConfirm } from "@/components/ConfirmDialog";
import { recordUsage } from "@/lib/usageStats";
import { useExperimentalFlags } from "@/features/settings/useExperimentalFlags";
import { reviewTriageKey } from "./myReviewsHelpers";
import { recordOwnVote } from "./reviewReturnTracking";
import { markRead } from "@/lib/readCommits";

/** `readCommit`: the version voted on, when it is not the one in the list. */
export function usePrReviewActions(pr: ReviewPullRequestSummary, readCommit = pr.sourceCommitId) {
  const queryClient = useQueryClient();
  const experimental = useExperimentalFlags();
  const [actionError, setActionError] = useState<string | null>(null);

  // Set in the ⋯ menu and not named in the Complete confirmation.
  const [deleteSourceBranch, setDeleteSourceBranch] = useState(false);
  const [transitionWorkItems, setTransitionWorkItems] = useState(false);

  const [editingDetails, setEditingDetails] = useState(false);
  const [draftTitle, setDraftTitleValue] = useState("");
  const [draftDescription, setDraftDescriptionValue] = useState("");
  const draftRevision = useRef(0);

  // Another PR selected: drop the error and any title/description edit, which
  // would otherwise be saved onto the newly selected PR. The completion options
  // were chosen for the previous PR too.
  const prKey = reviewTriageKey(pr);
  const currentKey = useRef(prKey);
  currentKey.current = prKey;
  useEffect(() => {
    setActionError(null);
    setEditingDetails(false);
    setDeleteSourceBranch(false);
    setTransitionWorkItems(false);
  }, [prKey]);

  /** Refreshes the PR a mutation ran on, which may no longer be the selected one. */
  function invalidateReview(target: PrLocatorInput) {
    void queryClient.invalidateQueries({
      queryKey: ["prReview", target.organizationId, target.repositoryId, target.pullRequestId],
    });
    void queryClient.invalidateQueries({ queryKey: ["myReviews", target.organizationId] });
    void queryClient.invalidateQueries({ queryKey: ["myCreatedPullRequests", target.organizationId] });
  }

  /** A failure is shown only while the PR it happened on is still selected. */
  function showError(mutationError: unknown, target: PrLocatorInput) {
    if (!isCurrentReview(target)) return;
    setActionError(commandErrorMessage(mutationError));
  }

  function isCurrentReview(target: PrLocatorInput) {
    return `${target.organizationId}:${target.repositoryId}:${target.pullRequestId}` === currentKey.current;
  }

  function finishAction(_data: unknown, target: PrLocatorInput) {
    if (isCurrentReview(target)) setActionError(null);
    invalidateReview(target);
  }

  const voteMutation = useMutation({
    mutationFn: submitPullRequestVote,
    // Another pull request can be selected by the time the vote is saved.
    onMutate: () => ({ votedCommit: readCommit, listedCommit: pr.sourceCommitId }),
    onSuccess: (_data, variables, { votedCommit, listedCommit }) => {
      if (variables.organizationId) {
        const targetKey = reviewTriageKey({ ...variables, organizationId: variables.organizationId });
        recordOwnVote(targetKey, variables.vote);
        if (variables.vote !== 0) markRead(targetKey, votedCommit, listedCommit);
        if (targetKey === currentKey.current) setActionError(null);
      }
      invalidateReview(variables);
    },
    onError: showError,
  });

  const commentMutation = useMutation({
    mutationFn: postPullRequestComment,
    onSuccess: finishAction,
    onError: showError,
  });

  const statusMutation = useMutation({
    mutationFn: setPullRequestThreadStatus,
    onSuccess: (_data, variables) => {
      // Only closing a thread counts as resolving one; reopening does not.
      if (["closed", "fixed", "wontFix", "byDesign"].includes(variables.status)) {
        recordUsage("resolvedThreads", experimental.usageStats);
      }
      finishAction(_data, variables);
    },
    onError: showError,
  });

  const likeMutation = useMutation({
    mutationFn: togglePullRequestCommentLike,
    onSuccess: finishAction,
    onError: showError,
  });

  const editMutation = useMutation({
    mutationFn: editPullRequestComment,
    onSuccess: finishAction,
    onError: showError,
  });

  const deleteMutation = useMutation({
    mutationFn: deletePullRequestComment,
    onSuccess: finishAction,
    onError: showError,
  });

  const [mergeStrategy, setMergeStrategy] = useState("squash");

  const updateMutation = useMutation({
    mutationFn: updatePullRequest,
    onSuccess: (data, variables) => {
      finishAction(data, variables);
      if (data.status === "completed" || data.status === "abandoned") {
        void queryClient.invalidateQueries({ queryKey: ["actionInbox"] });
      }
    },
    onError: showError,
  });

  const detailsMutation = useMutation({
    mutationFn: updatePullRequestDetails,
    onSuccess: (_data, variables) => invalidateReview(variables),
  });

  function startEditingDetails(currentTitle: string, currentDescription: string) {
    draftRevision.current += 1;
    setDraftTitleValue(currentTitle);
    setDraftDescriptionValue(currentDescription);
    setActionError(null);
    setEditingDetails(true);
  }

  function setDraftTitle(value: string) {
    draftRevision.current += 1;
    setDraftTitleValue(value);
  }

  function setDraftDescription(value: string) {
    draftRevision.current += 1;
    setDraftDescriptionValue(value);
  }

  function saveDetails() {
    if (!draftTitle.trim() || detailsMutation.isPending) return;
    const revision = draftRevision.current;
    const isCurrentDraft = () => currentKey.current === prKey && draftRevision.current === revision;
    detailsMutation.mutate(
      { ...prLocator(pr), title: draftTitle.trim(), description: draftDescription },
      {
        onSuccess: () => {
          if (!isCurrentDraft()) return;
          setActionError(null);
          setEditingDetails(false);
        },
        onError: (error, variables) => {
          if (isCurrentDraft()) showError(error, variables);
        },
      },
    );
  }

  const { confirm, dialogProps: confirmDialogProps } = useConfirm();

  function runPrAction(action: PullRequestAction, confirmMessage: string) {
    confirm({
      title: "Confirm",
      message: confirmMessage,
      destructive: action === "abandon",
      onConfirm: () =>
        updateMutation.mutate({
          ...prLocator(pr),
          action,
          ...(action === "complete" || action === "enableAutoComplete"
            ? {
                mergeStrategy,
                ...(!pr.organizationId.startsWith("github:") ? {
                  deleteSourceBranch,
                  ...(action === "complete" ? { transitionWorkItems } : {}),
                } : {}),
              }
            : {}),
        }),
    });
  }

  return {
    actionError,
    voteMutation,
    commentMutation,
    statusMutation,
    likeMutation,
    editMutation,
    deleteMutation,
    updateMutation,
    detailsMutation,
    mergeStrategy,
    setMergeStrategy,
    deleteSourceBranch,
    setDeleteSourceBranch,
    transitionWorkItems,
    setTransitionWorkItems,
    editingDetails,
    setEditingDetails,
    draftTitle,
    setDraftTitle,
    draftDescription,
    setDraftDescription,
    startEditingDetails,
    saveDetails,
    runPrAction,
    confirmDialogProps,
  };
}
