import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import type { PullRequestChanges } from "@/lib/azdoCommands";
import { useDiffCorpus } from "./useDiffCorpus";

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

function open(initialProps?: PullRequestChanges) {
  const client = new QueryClient();
  return renderHook((value: PullRequestChanges | undefined) => useDiffCorpus(pr, value, false), {
    initialProps, wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
}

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
