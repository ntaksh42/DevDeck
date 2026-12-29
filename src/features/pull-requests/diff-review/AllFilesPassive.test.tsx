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

function setup(threads: ComponentProps<typeof PrDiffAllFiles>["threads"] = [], path = "/example.ts") {
  const files = [{ path, changeType: "edit", originalPath: null }];
  const changes = { files, baseCommitId: "before", targetCommitId: "after", iterationId: null, compareTo: null };
  const props: ComponentProps<typeof PrDiffAllFiles> = {
    files, changes, latest: changes, live: null, stats: new Map(), pr: demoReviewPullRequests()[0],
    isViewed: () => false, onToggleViewed: vi.fn(), onSelect: vi.fn(), onVisibleFile: vi.fn(), onFoldLive: vi.fn(),
    notes: [], threads, commentFilter: "all", openedClosed: [new Set(), vi.fn()],
    ignoreWhitespace: false, renderedMarkdown: true, svgAsImage: true, split: false, wrap: false, splitRatio: 0.5,
    scrollRef: { current: null }, revealRef: { current: null }, renderThread: () => "discussion",
    onActivate: vi.fn(), onCallers: vi.fn(), extras: () => ({}), gapsOf: () => new Set(), onGaps: vi.fn(),
  };
  render(<QueryClientProvider client={new QueryClient()}><Host {...props} /></QueryClientProvider>);
  return props;
}

/** The two distances a file is watched at, moved by hand. */
function stubObservers() {
  const observers = new Map<number, (inside: boolean) => void>();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(cb: (entries: { isIntersecting: boolean }[]) => void, { rootMargin }: { rootMargin: string }) {
      observers.set(parseFloat(rootMargin), (inside) => cb([{ isIntersecting: inside }]));
    }
    observe() {}
    disconnect() {}
  });
  const notify = (index: number, inside: boolean) => {
    const distances = [...observers.keys()].sort((a, b) => a - b);
    expect(distances).toHaveLength(2);
    observers.get(distances[index])!(inside);
  };
  return {
    near: (inside: boolean) => notify(0, inside),
    withinDrop: (inside: boolean) => notify(1, inside),
  };
}

it("defers offscreen requests and forwards passive line actions to the correct file", async () => {
  const { near } = stubObservers();
  fetchDiff.mockResolvedValue({ baseContent: "old", targetContent: "new", filePath: "/example.ts" });
  const props = setup();
  act(() => near(false));
  expect(fetchDiff).not.toHaveBeenCalled();
  act(() => near(true));
  fireEvent.click(await screen.findByText("callers"));
  expect(props.onCallers).toHaveBeenCalledWith("/example.ts", "read");
  for (const label of ["comment", "expand"]) fireEvent.click(screen.getByText(label));
  expect(props.onActivate).toHaveBeenCalledWith("/example.ts", 0, "right", true);
  expect(screen.getByText("30 expanded")).toBeTruthy();
});

it("takes the lines out far from view, keeps their height, and draws them again", async () => {
  const { near, withinDrop } = stubObservers();
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(777);
  fetchDiff.mockResolvedValue({ baseContent: "old", targetContent: "new", filePath: "/example.ts" });
  setup();
  act(() => near(true));
  const line = await screen.findByText("callers");
  act(() => near(false));
  expect(screen.getByText("callers")).toBeTruthy();
  // Not while the focus is in it.
  line.focus();
  act(() => withinDrop(false));
  expect(screen.getByText("callers")).toBeTruthy();
  line.blur();
  act(() => withinDrop(false));
  expect(screen.queryByText("callers")).toBeNull();
  expect(document.querySelector<HTMLElement>("[data-diff-section] > [aria-hidden]")!.style.height).toBe("777px");
  act(() => near(true));
  expect(screen.getByText("callers")).toBeTruthy();
  expect(fetchDiff).toHaveBeenCalledOnce();
  vi.restoreAllMocks();
});

it("keeps a file with comments drawn, so nothing opened or written in them is lost", async () => {
  const { near, withinDrop } = stubObservers();
  fetchDiff.mockResolvedValue({ baseContent: "old", targetContent: "new", filePath: "/example.ts" });
  setup([{ ...demoThreadsFor(demoReviewPullRequests()[0].pullRequestId)[0], filePath: "/example.ts" }]);
  act(() => near(true));
  await screen.findByText("callers");
  act(() => withinDrop(false));
  expect(screen.getByText("callers")).toBeTruthy();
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

it("shows Markdown as it reads in a file without the cursor, and comments on all lines of a paragraph", async () => {
  fetchDiff.mockResolvedValue({ filePath: "/guide.md", baseContent: "# Title", targetContent: "# Title\n\nfirst\nsecond" });
  const props = setup([], "/guide.md");
  expect(await screen.findByRole("heading", { name: "Title" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Comment on after Markdown, lines 3 to 4" }));
  expect(props.onActivate).toHaveBeenCalledWith("/guide.md", 3, "right", true, { startIndex: 2, trigger: expect.any(HTMLButtonElement) });
  // A click on the text makes it the file the keys act on, as one on a line of code does.
  expect(props.onVisibleFile).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("heading", { name: "Title" }));
  expect(props.onVisibleFile).toHaveBeenCalledWith("/guide.md");
});
