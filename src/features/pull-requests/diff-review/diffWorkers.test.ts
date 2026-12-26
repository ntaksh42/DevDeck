import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { prepareDiff, preparedNow, prepareInWorker } from "./prepareDiff";
import { useDiffModel } from "./useDiffModel";

const jobs: Job[] = [];
class Job {
  constructor() { jobs.push(this); }
  postMessage = vi.fn();
  terminate = vi.fn();
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror?: () => void;
  send(data: unknown) { this.onmessage?.({ data }); }
}

const source = (filePath = "/x.ts", targetContent = "new") => ({
  filePath, baseContent: null, targetContent, targetUnavailableReason: null, baseUnavailableReason: null,
});
const large = () => source("/x.txt", "a".repeat(60001));
const colors = { base: [[{ text: "old", cls: "old" }]], target: [[{ text: "new", cls: "new" }]] };

beforeEach(() => {
  jobs.length = 0;
  vi.stubGlobal("Worker", Job);
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

it("shares expensive work by source and mode, with independent cancellation", async () => {
  const diff = large();
  const controller = new AbortController();
  const first = prepareInWorker(diff, false, controller.signal);
  const second = prepareInWorker(diff, false);
  controller.abort();
  await expect(first).rejects.toMatchObject({ name: "AbortError" });
  await expect(prepareInWorker(diff, false, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(jobs).toHaveLength(1);
  const prepared = prepareDiff(diff, false);
  jobs[0].send(prepared);
  expect(await second).toBe(prepared);
  expect(jobs[0].terminate).toHaveBeenCalledOnce();
  expect(await prepareInWorker(diff, false)).toBe(prepared);
  expect(preparedNow(diff, true)).toBeNull();
  expect(preparedNow({ baseContent: "x", targetContent: null }, true)?.stats.removed).toBe(1);
});

it("falls back to an inline comparison if the worker fails to load or execute", async () => {
  const pending = prepareInWorker(large(), false);
  jobs[0].onerror!();
  expect((await pending).stats.added).toBe(1);
  expect(jobs[0].terminate).toHaveBeenCalledOnce();
  vi.stubGlobal("Worker", class { constructor() { throw new Error("blocked"); } });
  expect((await prepareInWorker(large(), false)).lines).toHaveLength(1);
  const blocked = renderHook(() => useDiffModel(source(), false, true));
  expect(blocked.result.current.coloring.target).toBeNull();
  vi.stubGlobal("Worker", undefined);
  const plain = renderHook(() => useDiffModel(source(), false));
  expect(plain.result.current.lines[0].text).toBe("new");
  expect(preparedNow(large(), true)?.lines).toHaveLength(1);
});

it("keeps a late comparison from replacing the current file", async () => {
  const first = large();
  const next = large();
  const { result, rerender } = renderHook(diff => useDiffModel(diff, false), { initialProps: first });
  expect(result.current.computing).toBe(true);
  rerender(next);
  await act(async () => jobs[0].send(prepareDiff(first, false)));
  expect(result.current.computing).toBe(true);
  await act(async () => jobs[1].send(prepareDiff(next, false)));
  expect(result.current.computing).toBe(false);
  expect(result.current.stats.added).toBe(1);
});

it("ends the busy state after a dispatch failure", async () => {
  vi.stubGlobal("Worker", class extends Job {
    postMessage = vi.fn(() => { throw new Error("dispatch failed"); });
  });
  const diff = large();
  const { result } = renderHook(() => useDiffModel(diff, false));
  await waitFor(() => expect(result.current.computing).toBe(false));
  expect(result.current.lines).toHaveLength(1);
  expect(jobs[0].terminate).toHaveBeenCalledOnce();
});

it("waits for the selection to clear before applying colors", () => {
  const diff = source();
  const { result } = renderHook(() => useDiffModel(diff, false));
  document.body.innerHTML = "<div data-diff-scroll><code>hello</code></div>";
  const selection = window.getSelection()!;
  selection.selectAllChildren(document.querySelector("code")!);
  act(() => jobs[0].send(colors));
  document.dispatchEvent(new Event("selectionchange"));
  expect(result.current.coloring.target).toBeNull();
  selection.removeAllRanges();
  act(() => { document.dispatchEvent(new Event("selectionchange")); });
  expect(result.current.coloring.base).toEqual(colors.base);
  expect(result.current.coloring.target).toEqual(colors.target);
});

it("cancels foreground coloring and bounds the color cache", () => {
  const first = source();
  const { rerender, result } = renderHook(diff => useDiffModel(diff, false), { initialProps: first });
  act(() => jobs[0].send(colors));
  for (let i = 0; i < 40; i++) {
    rerender(source());
    act(() => jobs[jobs.length - 1].send(colors));
  }
  rerender(first);
  expect(result.current.coloring.target).toBeNull();
  jobs[jobs.length - 1].onerror!();
  expect(jobs[jobs.length - 1].terminate).toHaveBeenCalledOnce();
  rerender(source("/empty.ts", ""));
  expect(jobs[jobs.length - 1].onmessage).toBeNull();
});

it("drops cancelled background jobs and replaces a crashed shared worker", () => {
  const open = () => {
    const diff = source();
    return renderHook(() => useDiffModel(diff, false, true));
  };
  const first = open();
  const second = open();
  const third = open();
  const fourth = open();
  second.unmount();
  first.unmount();
  act(() => jobs[0].send(colors));
  expect(jobs[0].postMessage).toHaveBeenCalledTimes(2);
  act(() => jobs[0].onerror!());
  expect(third.result.current.coloring.base).toBeNull();
  act(() => jobs[1].send(colors));
  expect(fourth.result.current.coloring.target).toEqual(colors.target);
});

it("shows an empty model before a file loads and settles an unexpected rejected job", async () => {
  const pending = renderHook(() => useDiffModel(undefined, false));
  expect(pending.result.current.lines).toEqual([]);
  const module = await import("./prepareDiff");
  const job = vi.spyOn(module, "prepareInWorker").mockRejectedValueOnce(new Error("offline"));
  try {
    const diff = large();
    const { result } = renderHook(() => useDiffModel(diff, false));
    await waitFor(() => expect(result.current.computing).toBe(false));
    expect(result.current.language).toBeNull();
  } finally {
    job.mockRestore();
  }
});
