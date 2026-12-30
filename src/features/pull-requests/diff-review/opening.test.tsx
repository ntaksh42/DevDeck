import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { openingRange, useOpeningFallback } from "./openingRange";
import type { DiffRange } from "./PrDiffRangeSelect";
import { loadReviewPrefs, useReviewPrefs } from "./reviewPrefs";
import { openReview } from "./reviewTestHarness";
import { useAutoUnified } from "./useAutoUnified";
import { saveViewedMarks } from "./viewedStore";

const seen = vi.hoisted(() => ({ commit: null as string | null }));
vi.mock("@/lib/readCommits", async (original) => ({ ...await original<typeof import("@/lib/readCommits")>(), commitReadBefore: () => seen.commit }));
beforeEach(() => { seen.commit = null; });

const pr = { ...demoReviewPullRequests()[0], myVote: 0 };
const openFile = (dialog: HTMLElement) => dialog.querySelector('[data-diff-file][aria-current="true"]')?.getAttribute("data-diff-file");

it("goes on at the first file not viewed yet", async () => {
  const first = await openReview();
  const before = openFile(first.dialog);
  first.press("v", { altKey: true });
  const second = openFile(first.dialog);
  expect(second).not.toBe(before);
  first.press("Escape");
  first.press("Escape");
  document.body.innerHTML = "";
  const again = await openReview();
  expect(openFile(again.dialog)).toBe(second);
});

it("opens a review begun before on the changes since then", () => {
  expect(openingRange(pr, false)).toEqual({ kind: "all" });
  seen.commit = "before";
  // Only looked at, never reviewed: everything is still to be read.
  expect(openingRange(pr, false)).toEqual({ kind: "all" });
  saveViewedMarks(pr, { "/a.ts": "blob" });
  expect(openingRange(pr, false)).toEqual({ kind: "since", commitId: "before" });
  expect(openingRange(pr, true)).toEqual({ kind: "all" });
});

it("falls back to all changes only while opening", () => {
  const setRange = vi.fn();
  const since: DiffRange = { kind: "since", commitId: "before" };
  const { rerender } = renderHook(({ empty }) => useOpeningFallback(since, undefined, empty, setRange), { initialProps: { empty: false } });
  expect(setRange).not.toHaveBeenCalled();
  rerender({ empty: true });
  expect(setRange).toHaveBeenCalledExactlyOnceWith({ kind: "all" });
  rerender({ empty: false });
  rerender({ empty: true });
  expect(setRange).toHaveBeenCalledOnce();
});

it("shows Split as Unified while the diff is narrow, unless it is chosen there", () => {
  let width = 600;
  let resized = () => {};
  vi.stubGlobal("ResizeObserver", class { constructor(run: () => void) { resized = run; } observe() {} disconnect() {} });
  const pane = document.createElement("div");
  pane.getBoundingClientRect = () => new DOMRect(0, 0, width, 400);
  const before = vi.fn();
  const ref = { current: pane };
  const { result } = renderHook(() => {
    const [saved, save] = useReviewPrefs();
    return useAutoUnified(ref, saved, save, before);
  });
  const resize = (to: number) => act(() => { width = to; resized(); });
  expect(result.current.prefs.split).toBe(false);
  expect(loadReviewPrefs().split).toBe(true);
  resize(1000);
  expect(result.current.prefs.split).toBe(true);
  expect(before).toHaveBeenCalledOnce();
  resize(600);
  act(() => result.current.savePref("split", (value) => !value));
  expect(result.current.prefs.split).toBe(true);
  resize(1000);
  resize(600);
  expect(result.current.prefs.split).toBe(false);
  resize(0);
  expect(result.current.prefs.split).toBe(false);
  vi.unstubAllGlobals();
});

it("waits a moment for the marks in Azure DevOps, but keeps the file once a key is pressed", async () => {
  const first = await openReview();
  const [file, following] = [...first.dialog.querySelectorAll("[data-diff-file]")].map((row) => row.getAttribute("data-diff-file"));
  first.press("v");
  expect(openFile(first.dialog)).toBe(file);
  await waitFor(() => expect(Object.keys(localStorage).some((key) => key.startsWith("demoViewedFiles:"))).toBe(true));
  first.press("Escape");
  first.press("Escape");
  document.body.innerHTML = "";
  // Another PC: only Azure DevOps knows the mark.
  for (const key of Object.keys(localStorage)) if (key.startsWith("prDiffViewed")) localStorage.removeItem(key);
  const again = await openReview();
  await waitFor(() => expect(openFile(again.dialog)).toBe(following));
});
