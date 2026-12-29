import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { loadReviewPrefs, maxFileListWidth, useReviewPrefs, useWindowWidth } from "./reviewPrefs";
import { isViewed, loadViewedMarks, saveViewedMarks, useViewedMarks, withViewed } from "./viewedStore";
import { clearToasts, getSnapshot } from "@/lib/toast";

const pr = { organizationId: "github:demo", projectId: "project", repositoryId: "repo", pullRequestId: 1 };
const key = "prDiffViewed:github:demo:repo:1";

const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: new QueryClient() }, children);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("uses the commit when the service returns an empty blob ID", () => {
  const file = { path: "/test.ts", contentId: "" };
  const marks = withViewed({}, file, "head", true);
  expect(isViewed(marks, file, "head")).toBe(true);
  expect(isViewed(marks, file, "next")).toBe(false);
});

it("recovers valid entries from damaged review data", () => {
  for (const raw of ["null", "false", "{"]) {
    localStorage.setItem(key, raw);
    expect(loadViewedMarks(pr)).toEqual({});
  }
  localStorage.setItem(key, JSON.stringify({ a: "sha", b: 23 }));
  expect(loadViewedMarks(pr)).toEqual({ a: "sha" });
  for (const raw of ["false", "{"]) {
    localStorage.setItem("prDiffViewedOrder", raw);
    saveViewedMarks(pr, { a: "new" });
    expect(JSON.parse(localStorage.getItem("prDiffViewedOrder")!)).toEqual([key]);
  }
  saveViewedMarks(pr, {});
  expect(localStorage.getItem(key)).toBeNull();
});

it("repairs invalid settings and clamps saved widths", () => {
  localStorage.setItem("prDiffReviewPrefs", "{");
  expect(loadReviewPrefs().split).toBe(true);
  localStorage.setItem("prDiffReviewPrefs", JSON.stringify({
    version: 2, split: false, comments: "bad", ignoreWhitespace: "all", fileListWidth: 900,
  }));
  expect(loadReviewPrefs()).toMatchObject({
    split: false, comments: "all", ignoreWhitespace: "all", fileListWidth: 720,
  });
  localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ fileListWidth: "bad", splitRatio: 0, zoom: 9 }));
  expect(loadReviewPrefs()).toMatchObject({ fileListWidth: 288, splitRatio: 0.5, zoom: 2 });
  localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ zoom: 0.1 }));
  expect(loadReviewPrefs().zoom).toBe(0.5);
  localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ zoom: "bad" }));
  expect(loadReviewPrefs().zoom).toBe(1);
});

it("keeps preferences usable with storage disabled", () => {
  clearToasts();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
  expect(saveViewedMarks(pr, { a: "sha" })).toBe(false);
  expect(loadViewedMarks(pr)).toEqual({});
  const files = [{ path: "a", originalPath: null, changeType: "edit" }];
  const viewed = renderHook(() => useViewedMarks(pr, files, "head"), { wrapper });
  act(() => viewed.result.current.toggleViewed(files[0]));
  act(() => viewed.result.current.toggleViewed(files[0]));
  expect(getSnapshot().filter((toast) => /this session/i.test(toast.message))).toHaveLength(1);
  clearToasts();
  const { result } = renderHook(useReviewPrefs);
  act(() => result.current[1]("split", current => !current));
  expect(result.current[0].split).toBe(false);
  act(() => result.current[1]("comments", "active"));
  expect(result.current[0].comments).toBe("active");
});

it("tracks the viewport during a resize", () => {
  const { result } = renderHook(useWindowWidth);
  vi.stubGlobal("innerWidth", 777);
  act(() => { window.dispatchEvent(new Event("resize")); });
  expect(result.current).toBe(777);
});

it("keeps the diff readable without shrinking the list below its minimum", () => {
  expect([760, 1024, 1700].map(maxFileListWidth)).toEqual([240, 384, 720]);
});

it("toggles a group of files and falls back to path marks without revision data", () => {
  const files = ["a", "b"].map(path => ({ path, originalPath: null, changeType: "edit" }));
  const { result } = renderHook(() => useViewedMarks(pr, files, null), { wrapper });
  act(() => { result.current.setViewed(files, true); });
  expect(result.current.viewedCount).toBe(2);
  expect(loadViewedMarks(pr)).toEqual({ a: "", b: "" });
  act(() => result.current.toggleViewed(files[0]));
  expect(result.current.viewedCount).toBe(1);
  expect(result.current.checkViewed(files[1])).toBe(true);
  expect(isViewed(result.current.marks, { path: "b", contentId: "new" }, null)).toBe(false);
});
