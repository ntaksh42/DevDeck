import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import type { PullRequestChanges } from "@/lib/azdoCommands";
import { useDiffCorpus, useDiffCorpusPriority } from "./useDiffCorpus";

const fetchFile = vi.hoisted(() => vi.fn());
vi.mock("@/lib/azdoCommands", async original => ({
  ...await original<typeof import("@/lib/azdoCommands")>(), getPullRequestFileDiff: fetchFile,
}));

const pr = demoReviewPullRequests()[0];
const changes = (...paths: string[]): PullRequestChanges => ({
  files: paths.map(path => ({ path, changeType: "edit", originalPath: null })),
  targetCommitId: "head", baseCommitId: "base", iterationId: null, compareTo: null,
});
const content = { baseContent: "a", targetContent: "b" };
beforeEach(() => { fetchFile.mockReset().mockResolvedValue(content); });

function open(initialProps?: PullRequestChanges, needsIndex = true) {
  const client = new QueryClient();
  return renderHook((value: PullRequestChanges | undefined) => {
    const corpus = useDiffCorpus(pr, value, false);
    useDiffCorpusPriority(corpus.setReadPriority, "selected", true, needsIndex);
    return corpus;
  }, {
    initialProps, wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
}

it("leaves the queue paused for the open file and resumes immediately on search", async () => {
  let finishFirst!: () => void;
  fetchFile.mockReturnValueOnce(new Promise(resolve => { finishFirst = () => resolve(content); }));
  const { result } = open(changes("one", "two", "three", "four"), false);
  expect(fetchFile).not.toHaveBeenCalled();
  const priority = result.current.setReadPriority;
  try {
    vi.useFakeTimers();
    act(() => priority("background"));
    await act(() => vi.advanceTimersByTimeAsync(749));
    expect(fetchFile).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(fetchFile).toHaveBeenCalledOnce();
    act(() => priority("paused"));
    await act(async () => { finishFirst(); await vi.advanceTimersByTimeAsync(750); });
    expect(fetchFile).toHaveBeenCalledOnce();
    act(() => priority("interactive"));
    expect(fetchFile).toHaveBeenCalledTimes(4);
    await act(() => vi.advanceTimersByTimeAsync(151));
    expect(result.current.done).toBe(true);
    expect(result.current.lines.size).toBe(4);
    expect(fetchFile).toHaveBeenCalledTimes(4);
  } finally {
    vi.useRealTimers();
  }
});

it("recognizes a corrected file list of the same length without refetching unchanged files", async () => {
  const { result, rerender } = open(changes("a", "b"));
  await waitFor(() => expect(result.current.done).toBe(true));
  rerender(changes("a", "b"));
  expect(result.current.done).toBe(true);
  rerender(changes("a", "c"));
  await waitFor(() => expect(result.current.lines.has("c")).toBe(true), { timeout: 2000 });
  expect(result.current.stats.has("b")).toBe(false);
  expect(fetchFile).toHaveBeenCalledTimes(3);
});

it("paginates 150 files, ignores repeat requests and publishes partial failures", async () => {
  fetchFile.mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ baseUnavailableReason: "binary" })
    .mockResolvedValueOnce({ targetUnavailableReason: "tooLarge" });
  const { result } = open(changes(...Array.from({ length: 151 }, (_, i) => String(i))));
  act(() => result.current.loadMore!());
  await waitFor(() => expect(result.current.done).toBe(true));
  expect(result.current.remaining).toBe(1);
  expect(result.current.failed).toBe(true);
  expect(result.current.lines.size).toBe(147);
  act(() => result.current.loadMore!());
  await waitFor(() => expect(result.current.done).toBe(true));
  expect(result.current.stats.get("150")).toEqual({ added: 1, removed: 1 });
  act(() => result.current.loadMore!());
  expect(fetchFile).toHaveBeenCalledTimes(151);
});

it("keeps completed files searchable while another is pending and ignores stale responses", async () => {
  let finish!: () => void;
  fetchFile.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve(content); }));
  const { result, rerender } = open();
  expect(result.current.done).toBe(false);
  rerender(changes("slow", "fast"));
  await waitFor(() => expect(result.current.lines.has("fast")).toBe(true));
  expect(result.current.done).toBe(false);
  const load = result.current.loadMore!;
  rerender({ ...changes(), targetCommitId: "next" });
  await waitFor(() => expect(result.current.done).toBe(true));
  await act(async () => { finish(); load(); });
  expect(result.current.lines.size).toBe(0);
  expect(result.current.partial).toBe(false);
});
