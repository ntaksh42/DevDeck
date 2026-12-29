import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { PrViewedFile } from "@/lib/azdoCommands";
import { clearToasts, getSnapshot } from "@/lib/toast";
import { loadViewedMarks, saveViewedMarks, useViewedMarks } from "./viewedStore";
import { markKey, viewedFile } from "./viewedSync";

const server = vi.hoisted(() => ({ list: vi.fn(), set: vi.fn() }));
vi.mock("@/lib/azdoCommands", async (original) => ({
  ...await original<typeof import("@/lib/azdoCommands")>(),
  listPullRequestViewedFiles: server.list,
  setPullRequestFilesViewed: server.set,
}));

const pr = { organizationId: "org", projectId: "project", repositoryId: "repo", pullRequestId: 1 };
const edited = (path: string, contentId: string) => ({ path, contentId, originalPath: null, changeType: "edit" });
const a = edited("/a.cs", "AAAAAAAA11111111");
const b = edited("/b.cs", "BBBBBBBB11111111");
const gone = { ...edited("/gone.cs", "CCCCCCCC11111111"), changeType: "delete" };
const whole = { files: [a, b, gone], targetCommitId: "head" };
const syncKey = "prDiffViewedSync:org:repo:1";

/** What Azure DevOps holds, by `markKey`. */
let marked = new Set<string>();
const inAzure = (...files: (typeof a)[]) => { marked = new Set(files.map((file) => markKey(viewedFile(file)!))); };

function open(files = whole.files) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => useViewedMarks(pr, files, "head", whole), { wrapper });
}
const settled = (review: ReturnType<typeof open>) => waitFor(() => expect(review.result.current.settling).toBe(false));
const idle = () => waitFor(() => expect(JSON.parse(localStorage.getItem(syncKey) ?? "{}").pending ?? {}).toEqual({}));

beforeEach(() => {
  localStorage.clear();
  clearToasts();
  inAzure();
  server.list.mockReset().mockImplementation(async () => [...marked].map((key) => {
    const at = key.indexOf("@");
    return { path: key.slice(at + 1), contentId: key.slice(0, at) || null };
  }));
  server.set.mockReset().mockImplementation(async ({ files, viewed }: { files: PrViewedFile[]; viewed: boolean }) => {
    for (const file of files) if (viewed) marked.add(markKey(file)); else marked.delete(markKey(file));
  });
});

it("shows the marks of the web UI and drops those taken off there", async () => {
  inAzure(a, gone);
  const first = open();
  await waitFor(() => expect(first.result.current.viewedCount).toBe(2));
  expect(first.result.current.checkViewed(b)).toBe(false);
  first.unmount();
  inAzure(gone);
  const second = open();
  await settled(second);
  await waitFor(() => expect(second.result.current.viewedCount).toBe(1));
  expect(second.result.current.checkViewed(a)).toBe(false);
  expect(server.set).not.toHaveBeenCalled();
});

it("does not count a mark on earlier content", async () => {
  inAzure(edited("/a.cs", "99999999"));
  const review = open();
  await settled(review);
  expect(review.result.current.viewedCount).toBe(0);
});

it("carries over the marks made before they were shared, once", async () => {
  saveViewedMarks(pr, { "/a.cs": a.contentId, "/b.cs": "old content" });
  const first = open();
  await waitFor(() => expect(server.set).toHaveBeenCalledOnce());
  expect(server.set).toHaveBeenCalledWith(expect.objectContaining({ viewed: true, files: [{ path: "/a.cs", contentId: a.contentId }] }));
  await idle();
  first.unmount();
  inAzure();
  const second = open();
  await waitFor(() => expect(second.result.current.checkViewed(a)).toBe(false));
  expect(server.set).toHaveBeenCalledOnce();
});

it("sends V at once, and what is pressed meanwhile together after it", async () => {
  const review = open();
  await settled(review);
  let arrive = () => {};
  server.set.mockImplementationOnce(() => new Promise<void>((resolve) => { arrive = resolve; }));
  act(() => review.result.current.toggleViewed(a));
  await waitFor(() => expect(server.set).toHaveBeenCalledOnce());
  act(() => review.result.current.toggleViewed(b));
  act(() => review.result.current.toggleViewed(gone));
  act(() => review.result.current.toggleViewed(a));
  expect(server.set).toHaveBeenCalledOnce();
  await act(async () => arrive());
  await idle();
  expect(server.set.mock.calls.slice(1).map(([input]) => [input.viewed, input.files])).toEqual([
    [true, [{ path: "/b.cs", contentId: b.contentId }, { path: "/gone.cs", contentId: null }]],
    [false, [{ path: "/a.cs", contentId: a.contentId }]],
  ]);
  expect(review.result.current.viewedCount).toBe(2);
});

it("keeps what could not be sent and sends it on the next opening", async () => {
  server.set.mockRejectedValue(new Error("offline"));
  const first = open();
  await settled(first);
  act(() => first.result.current.toggleViewed(a));
  await waitFor(() => expect(getSnapshot()).toHaveLength(1));
  act(() => first.result.current.toggleViewed(b));
  await waitFor(() => expect(server.set).toHaveBeenCalledTimes(2));
  await act(async () => {});
  // Told once, not for every file.
  expect(getSnapshot()).toHaveLength(1);
  first.unmount();
  server.set.mockReset().mockImplementation(async ({ files }: { files: PrViewedFile[] }) => { for (const file of files) marked.add(markKey(file)); });
  const second = open();
  expect(second.result.current.viewedCount).toBe(2);
  await settled(second);
  await idle();
  expect(marked.size).toBe(2);
  expect(second.result.current.viewedCount).toBe(2);
});

it("keeps a change made while the marks are being read", async () => {
  let answer = (_: PrViewedFile[]) => {};
  server.list.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
  const review = open();
  await waitFor(() => expect(server.list).toHaveBeenCalled());
  act(() => review.result.current.toggleViewed(a));
  await idle();
  await act(async () => answer([{ path: "/b.cs", contentId: "bbbbbbbb" }]));
  await waitFor(() => expect(review.result.current.viewedCount).toBe(2));
});

it("goes on with the marks of this PC when Azure DevOps cannot be read", async () => {
  saveViewedMarks(pr, { "/a.cs": a.contentId });
  server.list.mockRejectedValue(new Error("gone"));
  const review = open();
  await settled(review);
  expect(review.result.current.viewedCount).toBe(1);
  expect(loadViewedMarks(pr)).toEqual({ "/a.cs": a.contentId });
});
