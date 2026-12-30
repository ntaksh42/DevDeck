import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";
import type { DiffRange } from "./PrDiffRangeSelect";
import { changedFileCount, usePrDiffData } from "./usePrDiffData";

const seen = vi.hoisted(() => ({ commit: null as string | null }));
const markRead = vi.hoisted(() => vi.fn());
vi.mock("@/lib/readCommits", () => ({ commitReadBefore: () => seen.commit, markRead }));
vi.mock("@/lib/azdoCommands", async (original) => ({
  ...(await original<typeof import("@/lib/azdoCommands")>()),
  listPullRequestChanges: () => Promise.resolve({ targetCommitId: "t", sourceCommitId: "s", files: [] }),
  listPullRequestChangesForRange: () => Promise.resolve({ targetCommitId: "c", files: [] }),
  listPullRequestChangesSince: () => new Promise(() => {}),
}));

function render(range: DiffRange = { kind: "all" }) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => usePrDiffData({ pullRequestId: 1 } as ReviewPullRequestSummary, range), { wrapper });
}

// An empty set keeps the New filter from opening an unchanged file while the comparison loads.
it("lists nothing as new while the comparison loads", async () => {
  seen.commit = "before";
  const { result } = render();
  await waitFor(() => expect(result.current.whole).toBeDefined());
  expect(result.current.comparedPaths?.size).toBe(0);
  expect(result.current.newUnavailable).toBeNull();
});

it("does not apply New without an earlier reviewed version", () => {
  seen.commit = null;
  const { result } = render();
  expect(result.current.comparedPaths).toBeUndefined();
  expect(result.current.newUnavailable).toContain("no push since");
});

it("records the version on screen as read and keeps comparing with the one before", async () => {
  seen.commit = "before";
  const { result, rerender } = render();
  await waitFor(() => expect(markRead).toHaveBeenCalledWith(expect.any(String), "t", undefined));
  seen.commit = null;
  rerender();
  expect(result.current.previousCommit).toBe("before");
});

it("counts the files a push added, changed or removed", () => {
  const version = (commit: string, files: Record<string, string>) => ({
    baseCommitId: "b", targetCommitId: commit,
    files: Object.entries(files).map(([path, contentId]) => ({ path, contentId, changeType: "edit", originalPath: null })),
  });
  const shown = version("1", { "/same": "a", "/changed": "a", "/gone": "a" });
  expect(changedFileCount(shown, version("2", { "/same": "a", "/changed": "b", "/new": "a" }))).toBe(3);
  expect(changedFileCount(shown, shown)).toBe(0);
});

it("does not take a single commit for the whole pull request", async () => {
  markRead.mockClear();
  const { result } = render({ kind: "commit", commitId: "c" });
  await waitFor(() => expect(result.current.changes).toBeDefined());
  await waitFor(() => expect(result.current.whole).toBeDefined());
  expect(markRead.mock.calls.filter(([, commit]) => commit)).toEqual([]);
});

it("finds the version read before when the list is behind the files", async () => {
  seen.commit = null;
  const { result } = render();
  seen.commit = "read";
  await waitFor(() => expect(result.current.previousCommit).toBe("read"));
});
