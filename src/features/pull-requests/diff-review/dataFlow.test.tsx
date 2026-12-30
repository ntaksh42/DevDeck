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
vi.mock("@/lib/readCommits", async original => ({ ...await original<typeof import("@/lib/readCommits")>(), commitReadBefore: () => "prior" }));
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

it("fetches only the file stopped on while files go by quickly", async () => {
  vi.useFakeTimers();
  vi.advanceTimersByTime(60_000);
  try {
    const many = Array.from({ length: 12 }, (_, i) => ({ ...files[0], path: `/f${i}` }));
    const changes = { ...shown, files: many };
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const fetched = () => api.getPullRequestFileDiff.mock.calls.map(([arg]) => arg.filePath);
    const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    api.getPullRequestFileDiff.mockReset().mockImplementation(async ({ filePath }) => ({ filePath }));
    const { result, rerender } = renderHook((at: number) => {
      const { data, error } = useOpenFileDiff(pr, changes, many[at], many[at + 1] ?? null);
      return { data, error };
    }, { wrapper, initialProps: 0 });
    await wait(0);
    expect(fetched()).toEqual(["/f0", "/f1"]);
    for (let at = 1; at <= 8; at += 1) {
      rerender(at);
      await wait(30);
    }
    expect(fetched()).toEqual(["/f0", "/f1"]);
    expect(result.current.data).toBeUndefined();
    await wait(200);
    expect(fetched()).toEqual(["/f0", "/f1", "/f8", "/f9"]);
    expect(result.current.data?.filePath).toBe("/f8");

    // A step taken after a pause is fetched at once, and so is a file passed before.
    await wait(1000);
    rerender(3);
    await wait(0);
    expect(result.current.data?.filePath).toBe("/f3");

    // The window coming back to the front retries a diff that could not be read.
    await wait(1000);
    api.getPullRequestFileDiff.mockRejectedValueOnce(new Error("offline"));
    rerender(11);
    await wait(0);
    expect(result.current.error?.message).toBe("offline");
    await act(() => client.refetchQueries({ type: "active", stale: true }));
    await wait(0);
    expect(result.current.data?.filePath).toBe("/f11");
  } finally {
    vi.useRealTimers();
  }
});

it("does not report changesError when a refetch fails while changes are already shown", async () => {
  api.listPullRequestChanges.mockReset();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  api.listPullRequestChanges.mockResolvedValueOnce(shown).mockRejectedValue(new Error("transient outage"));
  api.listPullRequestChangesSince.mockResolvedValue({ ...shown, files: [] });
  api.listPullRequestCommits.mockResolvedValue([]);
  api.listPullRequestIterations.mockResolvedValue([]);
  api.getPullRequestReview.mockResolvedValue({});
  const { result } = renderHook(() => usePrDiffData(pr, { kind: "all" }), { wrapper });
  await waitFor(() => expect(result.current.changes?.targetCommitId).toBe("first"));

  await act(() => client.refetchQueries({ queryKey }));
  await waitFor(() => expect(api.listPullRequestChanges).toHaveBeenCalledTimes(2));
  expect(result.current.changes?.targetCommitId).toBe("first");
  expect(result.current.changesError).toBeNull();
});
