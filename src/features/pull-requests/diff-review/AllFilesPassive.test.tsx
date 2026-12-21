import { useState, type ComponentProps } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { demoThreadsFor } from "@/lib/demo/prReview";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { PrDiffAllFiles } from "./PrDiffAllFiles";
import type { PrDiffFileView } from "./PrDiffFileView";

vi.mock("./PrDiffFileView", () => ({
  PrDiffFileView: (view: ComponentProps<typeof PrDiffFileView>) => <>
    <button onClick={() => view.onCallers("read")}>callers</button>
    <button onClick={() => view.onPickLine(0, true)}>comment</button>
    <button onClick={() => view.onGapAction(1, 30, "all")}>expand</button>
    <span>{view.expandedGaps.size} expanded</span>
  </>,
}));

const fetchDiff = vi.hoisted(() => vi.fn());
vi.mock("@/lib/azdoCommands", async original => ({
  ...await original<typeof import("@/lib/azdoCommands")>(),
  getPullRequestFileDiff: fetchDiff,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  fetchDiff.mockReset();
});

/** Holds the opened lines, as the review does. */
function Host(props: ComponentProps<typeof PrDiffAllFiles>) {
  const [gaps, setGaps] = useState<ReadonlySet<number>>(new Set());
  return <PrDiffAllFiles {...props} gapsOf={() => gaps} onGaps={(_path, change) => setGaps(change)} />;
}

function setup(threads: ComponentProps<typeof PrDiffAllFiles>["threads"] = []) {
  const files = [{ path: "/example.ts", changeType: "edit", originalPath: null }];
  const changes = { files, baseCommitId: "before", targetCommitId: "after", iterationId: null, compareTo: null };
  const props: ComponentProps<typeof PrDiffAllFiles> = {
    files, changes, latest: changes, live: null, stats: new Map(), pr: demoReviewPullRequests()[0],
    isViewed: () => false, onToggleViewed: vi.fn(), onSelect: vi.fn(), onVisibleFile: vi.fn(),
    notes: [], threads, commentFilter: "all", openedClosed: [new Set(), vi.fn()],
    ignoreWhitespace: false, split: false, wrap: false, splitRatio: 0.5,
    scrollRef: { current: null }, revealRef: { current: null }, renderThread: () => "discussion",
    onActivate: vi.fn(), onCallers: vi.fn(), extras: () => ({}), gapsOf: () => new Set(), onGaps: vi.fn(),
  };
  render(<QueryClientProvider client={new QueryClient()}><Host {...props} /></QueryClientProvider>);
  return props;
}

it("defers offscreen requests and forwards passive line actions to the correct file", async () => {
  let notify: (near: boolean) => void;
  const disconnect = vi.fn();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
      notify = near => cb([{ isIntersecting: near }]);
    }
    observe() {}
    disconnect = disconnect;
  });
  fetchDiff.mockResolvedValue({ baseContent: "old", targetContent: "new", filePath: "/example.ts" });
  const props = setup();
  act(() => notify(false));
  expect(fetchDiff).not.toHaveBeenCalled();
  act(() => notify(true));
  fireEvent.click(await screen.findByText("callers"));
  expect(disconnect).toHaveBeenCalled();
  expect(props.onCallers).toHaveBeenCalledWith("/example.ts", "read");
  for (const label of ["comment", "expand"]) fireEvent.click(screen.getByText(label));
  expect(props.onActivate).toHaveBeenCalledWith("/example.ts", 0, "right", true);
  expect(screen.getByText("30 expanded")).toBeTruthy();
});

it("shows a failed fetch in its section", async () => {
  fetchDiff.mockRejectedValue(new Error("offline"));
  setup();
  expect(await screen.findByText("offline")).toBeTruthy();
});

it("explains why the old revision cannot be displayed", async () => {
  fetchDiff.mockResolvedValue({ baseUnavailableReason: "unknown", filePath: "/example.ts", baseContent: null, targetContent: null });
  setup();
  expect(await screen.findByText("The diff is not available.")).toBeTruthy();
});

it("retains a discussion whose original line is gone", async () => {
  const thread = demoThreadsFor(demoReviewPullRequests()[0].pullRequestId).find(t => t.comments.some(c => !c.isSystem))!;
  fetchDiff.mockResolvedValue({ filePath: "/example.ts", baseContent: null, targetContent: "test" });
  setup([{ ...thread, filePath: "/example.ts", rightLine: null, leftLine: null }]);
  expect(await screen.findByText("discussion")).toBeTruthy();
  expect(await screen.findByText("callers")).toBeTruthy();
  expect(screen.getByText("discussion")).toBeTruthy();
});
