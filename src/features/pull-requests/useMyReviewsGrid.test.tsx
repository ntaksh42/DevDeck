import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as commands from "@/lib/azdoCommands";
import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { reconcileReturns } from "./reviewReturnTracking";
import { reviewTriageKey } from "./myReviewsHelpers";
import { useMyReviewsGrid } from "./useMyReviewsGrid";

// The browser demo marks one PR as returned by itself, which would hide a lost mark.
vi.mock("@/lib/runtime", async (original) => ({
  ...(await original<typeof import("@/lib/runtime")>()),
  isTauriRuntime: () => true,
}));

const row = (id: number, organizationId = "org"): ReviewPullRequestSummary => ({
  organizationId, projectId: "p", projectName: "Project", repositoryId: "r", repositoryName: "repo",
  pullRequestId: id, title: `PR ${id}`, createdBy: "John", creationDate: `2026-01-0${9 - id}T00:00:00Z`,
  targetRefName: "main", webUrl: null, myVote: 0, myVoteLabel: "No vote", myIsRequired: false, isDraft: false,
  mergeStatus: null, ciStatus: null, ciContext: null, ciCheckCount: 0,
});

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(commands, "listPullRequestChanges").mockResolvedValue({ baseCommitId: null, targetCommitId: null, files: [] });
  vi.spyOn(commands, "getAppSettings").mockReturnValue(new Promise(() => undefined));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function mount(rows?: ReviewPullRequestSummary[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["activeOrganization"], { id: "org" });
  if (rows) client.setQueryData(["myReviews", "org"], rows);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, ...renderHook(() => useMyReviewsGrid({}), { wrapper }) };
}

describe("Returned marks", () => {
  const key = reviewTriageKey(row(1));

  it("survive a restart, where the list is still loading at first", async () => {
    reconcileReturns([{ key, myVote: -5 }], "org:");
    let load!: (rows: ReviewPullRequestSummary[]) => void;
    vi.spyOn(commands, "listMyReviewPullRequests").mockReturnValue(new Promise((resolve) => (load = resolve)));
    const { result } = mount();
    await waitFor(() => expect(load).toBeDefined());
    await act(async () => load([row(1)]));
    await waitFor(() => expect(result.current.sortedPrs).toHaveLength(1));
    expect([...result.current.returnedKeys]).toEqual([key]);
  });

  it("keep the votes of another connection's PRs", async () => {
    const other = reviewTriageKey(row(1, "other"));
    reconcileReturns([{ key: other, myVote: 10 }], "other:");
    const { result } = mount([row(1)]);
    await waitFor(() => expect(result.current.sortedPrs).toHaveLength(1));
    expect([...reconcileReturns([{ key: other, myVote: 0 }], "other:")]).toEqual([other]);
  });
});

describe("voting from the grid", () => {
  it("sends a vote on the next PR while the previous one is still being saved", async () => {
    const done: (() => void)[] = [];
    const vote = vi.spyOn(commands, "submitPullRequestVote").mockImplementation(
      () => new Promise((resolve) => done.push(() => resolve({} as never))),
    );
    vi.spyOn(commands, "listMyReviewPullRequests").mockResolvedValue([row(1), row(2)]);
    const { result } = mount([row(1), row(2)]);
    await act(async () => result.current.voteSelected(10, "Approve"));
    // A repeated key on the same PR is still ignored.
    await act(async () => result.current.voteSelected(10, "Approve"));
    act(() => result.current.setSelectedIndex(1));
    await act(async () => result.current.voteSelected(5, "Suggestions"));
    expect(vote.mock.calls.map(([input]) => [input.pullRequestId, input.vote])).toEqual([[1, 10], [2, 5]]);
    // Both votes count as my own, so clearing one is not read as a reset by the author.
    reconcileReturns([row(1), row(2)].map((pr) => ({ key: reviewTriageKey(pr), myVote: 10 })), "org:");
    await act(async () => done.forEach((finish) => finish()));
    expect(result.current.copyToast).toBe("Voted: Suggestions");
    await act(async () => result.current.voteSelected(0, "No vote"));
    expect(vote).toHaveBeenCalledTimes(3);
  });
});
