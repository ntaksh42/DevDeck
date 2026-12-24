import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as commands from "@/lib/azdoCommands";
import type { PrReviewer, PrThread, ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { usePrReviewActions } from "./usePrReviewActions";
import * as returnTracking from "./reviewReturnTracking";

const prA: ReviewPullRequestSummary = {
  organizationId: "contoso",
  projectId: "project-1",
  projectName: "Platform",
  repositoryId: "repo-1",
  repositoryName: "azdo-dashboard",
  pullRequestId: 101,
  title: "PR A",
  createdBy: "Author",
  creationDate: "2026-06-14T00:00:00Z",
  targetRefName: "main",
  webUrl: null,
  myVote: 0,
  myVoteLabel: "No vote",
  myIsRequired: false,
  isDraft: false,
  mergeStatus: null,
  ciStatus: null,
  ciContext: null,
  ciCheckCount: 0,
};

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

describe("usePrReviewActions", () => {
  afterEach(() => vi.restoreAllMocks());

  it("drops a title / description edit when another PR is selected", () => {
    const { result, rerender } = renderHook(({ pr }) => usePrReviewActions(pr), {
      wrapper,
      initialProps: { pr: prA },
    });
    act(() => result.current.startEditingDetails("PR A", "about A"));
    expect(result.current.editingDetails).toBe(true);

    rerender({ pr: { ...prA, pullRequestId: 102, title: "PR B" } });
    expect(result.current.editingDetails).toBe(false);
  });

  it("does not carry the completion options over to another PR", async () => {
    const update = vi.spyOn(commands, "updatePullRequest").mockReturnValue(new Promise(() => undefined));
    const { result, rerender } = renderHook(({ pr }) => usePrReviewActions(pr), {
      wrapper,
      initialProps: { pr: prA },
    });
    act(() => {
      result.current.setDeleteSourceBranch(true);
      result.current.setTransitionWorkItems(true);
    });
    rerender({ pr: { ...prA, pullRequestId: 102, title: "PR B" } });
    act(() => result.current.runPrAction("complete", "Complete?"));
    act(() => result.current.confirmDialogProps?.onConfirm());
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][0]).toMatchObject({
      pullRequestId: 102,
      deleteSourceBranch: false,
      transitionWorkItems: false,
    });
  });

  it("records a pending vote on its original PR after selection changes", async () => {
    let completeVote!: (reviewer: PrReviewer) => void;
    const submit = vi.spyOn(commands, "submitPullRequestVote").mockReturnValueOnce(
      new Promise((resolve) => { completeVote = resolve; }),
    );
    const recordVote = vi.spyOn(returnTracking, "recordOwnVote");
    const { result, rerender } = renderHook(({ pr }) => usePrReviewActions(pr), {
      wrapper,
      initialProps: { pr: prA },
    });

    act(() => result.current.voteMutation.mutate({ ...commands.prLocator(prA), vote: 0 }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    rerender({ pr: { ...prA, pullRequestId: 102 } });
    completeVote({
      id: "demo-user", displayName: "Demo User", vote: 0, voteLabel: "No vote",
      isRequired: true, isMe: true,
    });
    await waitFor(() => expect(recordVote).toHaveBeenCalledTimes(1));
    expect(recordVote).toHaveBeenCalledWith("contoso:repo-1:101", 0);
  });

  it("does not clear the selected PR's error when another PR's comment finishes", async () => {
    let finishComment!: (thread: PrThread) => void;
    const post = vi.spyOn(commands, "postPullRequestComment").mockReturnValueOnce(
      new Promise((resolve) => { finishComment = resolve; }),
    );
    vi.spyOn(commands, "submitPullRequestVote").mockRejectedValueOnce(new Error("Vote denied"));
    const prB = { ...prA, pullRequestId: 102 };
    const { result, rerender } = renderHook(({ pr }) => usePrReviewActions(pr), {
      wrapper,
      initialProps: { pr: prA },
    });
    let posting!: Promise<PrThread>;
    act(() => {
      posting = result.current.commentMutation.mutateAsync({ ...commands.prLocator(prA), content: "Comment" });
    });
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    rerender({ pr: prB });
    await act(async () => {
      await result.current.voteMutation.mutateAsync({ ...commands.prLocator(prB), vote: 10 }).catch(() => {});
    });
    expect(result.current.actionError).toBe("Vote denied");

    await act(async () => {
      finishComment({
        id: 1, status: "active", isResolved: false,
        filePath: null, rightLine: null, rightLineEnd: null, leftLine: null, leftLineEnd: null, comments: [],
      });
      await posting;
    });

    expect(result.current.actionError).toBe("Vote denied");
  });

  it.each([101, 102, null])("keeps draft changes made during an earlier save (%s)", async (pullRequestId) => {
    let completeSave!: (details: { title: string; description: string | null }) => void;
    const save = vi.spyOn(commands, "updatePullRequestDetails").mockReturnValueOnce(
      new Promise((resolve) => { completeSave = resolve; }),
    );
    const { result, rerender } = renderHook(({ pr }) => usePrReviewActions(pr), {
      wrapper,
      initialProps: { pr: prA },
    });
    act(() => result.current.startEditingDetails("first edit", ""));
    act(() => result.current.saveDetails());
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));

    if (pullRequestId === null) {
      act(() => result.current.setDraftDescription("keep this draft"));
    } else {
      rerender({ pr: { ...prA, pullRequestId } });
      act(() => result.current.startEditingDetails("new edit", "keep this draft"));
    }
    completeSave({ title: "first edit", description: null });
    await waitFor(() => expect(result.current.detailsMutation.isSuccess).toBe(true));
    expect(result.current.editingDetails).toBe(true);
    expect(result.current.draftDescription).toBe("keep this draft");
  });
});
