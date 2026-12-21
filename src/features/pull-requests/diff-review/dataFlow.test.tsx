import type { PrChangedFile } from "@/lib/azdoCommands";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import type { DiffRange } from "./PrDiffRangeSelect";
import { EMPTY_FILE_FILTER } from "./fileFilter";
import { selectFiles, useOpenFileDiff, usePrDiffData } from "./usePrDiffData";

const api = vi.hoisted(() => ({
  listPullRequestChanges: vi.fn(), listPullRequestChangesSince: vi.fn(), listPullRequestChangesForRange: vi.fn(),
  listPullRequestCommits: vi.fn(), listPullRequestIterations: vi.fn(), getPullRequestReview: vi.fn(),
  getPullRequestFileDiff: vi.fn(),
}));
vi.mock("@/lib/azdoCommands", async original => ({ ...await original<typeof import("@/lib/azdoCommands")>(), ...api }));
vi.mock("@/lib/lastSeen", async original => ({ ...await original<typeof import("@/lib/lastSeen")>(), commitSeenBefore: () => "prior" }));
const pr = demoReviewPullRequests()[0];
const files = ["/one", "/two"].map(path => ({ path, originalPath: null, changeType: "edit", contentId: null, changeTrackingId: null }));
const shown = { baseCommitId: "base", targetCommitId: "first", iterationId: 1, compareTo: 0, files };
const queryKey = ["pullRequestChanges", pr.organizationId, pr.repositoryId, pr.pullRequestId];

it("holds a new push, accepts same-version corrections and filters merged files out of since", async () => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  api.listPullRequestChanges.mockResolvedValue(shown);
  api.listPullRequestChangesSince.mockResolvedValue({ ...shown, files: [files[0], { ...files[1], path: "/merged" }] });
  api.listPullRequestCommits.mockResolvedValue([]);
  api.listPullRequestIterations.mockResolvedValue([]);
  api.getPullRequestReview.mockResolvedValue({});
  api.listPullRequestChangesForRange.mockResolvedValueOnce(shown).mockRejectedValueOnce(new Error("commit unavailable"));
  const { result, rerender } = renderHook((range: DiffRange) => usePrDiffData(pr, range),
    { wrapper, initialProps: { kind: "all" } as DiffRange });
  await waitFor(() => expect([...result.current.sincePaths]).toEqual(["/one"]));
  act(() => { client.setQueryData(queryKey, { ...shown, files: [files[0]] }); });
  await waitFor(() => expect(result.current.changes?.files).toHaveLength(1));
  act(() => { client.setQueryData(queryKey, { ...shown, targetCommitId: "second", iterationId: 2 }); });
  await waitFor(() => expect(result.current.newPush).toBe(true));
  expect(result.current.changes?.targetCommitId).toBe("first");
  act(() => result.current.showNewPush());
  expect(result.current.changes?.targetCommitId).toBe("second");
  rerender({ kind: "since", commitId: "prior" });
  await waitFor(() => expect(result.current.changes?.files).toEqual([files[0]]));
  rerender({ kind: "iteration", iterationId: 1, compareTo: 0 });
  await waitFor(() => expect(result.current.changes).toEqual(shown));
  expect(api.listPullRequestChangesForRange).toHaveBeenCalledWith(expect.objectContaining({ iterationId: 1, compareTo: 0 }));
  rerender({ kind: "commit", commitId: "bad" });
  await waitFor(() => expect(result.current.changesError?.message).toBe("commit unavailable"));
  expect(api.listPullRequestChangesForRange).toHaveBeenLastCalledWith(expect.objectContaining({ commitId: "bad" }));
});

it("lists viewed files, retaining a filtered selection without prefetching an unrelated neighbor", async () => {
  const viewed = (file: PrChangedFile) => file.path === "/two";
  const filtered = selectFiles(shown, [], "/one", { ...EMPTY_FILE_FILTER, status: "Viewed" }, viewed);
  expect(filtered.files).toEqual([files[1]]);
  expect(filtered.selected).toBe(files[0]);
  expect(filtered.next).toBeNull();
  expect(selectFiles(undefined, [], null, EMPTY_FILE_FILTER, viewed).selected).toBeNull();
  const all = selectFiles(shown, [], null, EMPTY_FILE_FILTER, viewed);
  const client = new QueryClient();
  api.getPullRequestFileDiff.mockResolvedValue({});
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useOpenFileDiff(pr, shown, all.selected, all.next), { wrapper });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(api.getPullRequestFileDiff.mock.calls.map(([arg]) => arg.filePath).sort()).toEqual(["/one", "/two"]);
});
