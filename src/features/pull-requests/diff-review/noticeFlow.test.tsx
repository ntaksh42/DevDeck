import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import type { PrThread, PullRequestReview } from "@/lib/azdoCommands";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { FileNotices, insteadOfLines, NewPushNotice } from "./FileNotices";
import { myVoteLabel, PrDiffHeader, ToggleButton } from "./PrDiffChrome";
import { PrDiffShortcutBar } from "./PrDiffShortcutBar";
import { buildDiffLines } from "./diffModel";
import type { MarkdownReview } from "./MarkdownDiffView";

const actions = vi.hoisted(() => ({ requestHelp: vi.fn(), openExternalUrl: vi.fn() }));
vi.mock("@/lib/helpEvents", () => actions);
vi.mock("@/lib/openExternal", () => actions);
vi.mock("./PrDiffImageView", () => ({ isImageFilePath: (path: string) => path.endsWith(".png"), PrDiffImageView: ({ dataUrls }: { dataUrls?: { baseDataUrl: string | null; targetDataUrl: string | null } }) => dataUrls ? `SVG:${Boolean(dataUrls.baseDataUrl)}:${Boolean(dataUrls.targetDataUrl)}` : "Image" }));
vi.mock("./MarkdownDiffView", async original => ({
  ...await original<typeof import("./MarkdownDiffView")>(),
  MarkdownDiffView: ({ review }: { review: MarkdownReview }) => <>
    {review.annotations.map(a => <div key={a.id}>{a.side} {a.first}-{a.last} {a.content}</div>)}
    {(["left", "right"] as const).map(side => <button key={side} onClick={e =>
      review.onComment({ side, first: 1, last: 1 }, e.currentTarget)}>{side}</button>)}
    <button onClick={e => review.onComment({ side: "right", first: 90, last: 100 }, e.currentTarget)}>stale</button>
  </>,
}));

const pr = demoReviewPullRequests()[0];
const file = { path: "/read.md", originalPath: null, changeType: "edit", changeTrackingId: null, contentId: null };
const changes = { files: [file], baseCommitId: "b", targetCommitId: "t", compareTo: null, iterationId: null };
const diff = { filePath: file.path, baseContent: "old", targetContent: "new", baseUnavailableReason: null, targetUnavailableReason: null };
const left = { id: 1, leftLine: 1, leftLineEnd: 2 } as PrThread;
const right = { id: 2, rightLine: 2, rightLineEnd: 1 } as PrThread;
const loose = { id: 3 } as PrThread;
const markdown = {
  lines: buildDiffLines("old", "new"),
  cursor: null,
  placed: { byLine: new Map([[0, [left, right, loose]]]), unplaced: [loose] },
  renderThread: (t: PrThread) => "thread" + t.id,
  target: null, composer: "draft", onOpen: vi.fn(),
};
const input = { pr, changes, file, diff, computing: false, error: null, fileUrl: "https://example.org",
  rendered: true, split: true, stats: { added: 1, removed: 1 }, markdown };

const client = new QueryClient();
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;

it("maps Markdown comments and skips stale block coordinates", () => {
  const view = render(insteadOfLines(input), { wrapper });
  expect(screen.getByText("left 1-2 thread1")).toBeTruthy();
  expect(screen.getByText("right 1-2 thread2")).toBeTruthy();
  expect(screen.getByText("thread3")).toBeTruthy();
  for (const key of ["left", "right", "stale"]) fireEvent.click(screen.getByText(key));
  expect(markdown.onOpen.mock.calls.map(call => call[0])).toEqual([
    { kind: "lines", startIndex: 0, endIndex: 0, side: "left" },
    { kind: "lines", startIndex: 1, endIndex: 1, side: "right" },
  ]);
  for (const index of [0, 1, 9]) {
    view.rerender(insteadOfLines({ ...input, markdown: { ...markdown,
      target: { kind: "lines", startIndex: index, endIndex: index } } }));
    if (index === 9) expect(screen.queryByText(/draft/)).toBeNull();
    else expect(screen.getByText((index ? "right" : "left") + " 1-1 draft")).toBeTruthy();
  }
  // The left side was picked, but an added line is only on the right.
  view.rerender(insteadOfLines({ ...input, markdown: { ...markdown,
    target: { kind: "lines", startIndex: 1, endIndex: 1, side: "left" } } }));
  expect(screen.getByText("right 1-1 draft")).toBeTruthy();
  view.rerender(insteadOfLines({ ...input, markdown: { ...markdown, target: { kind: "file" } } }));
  expect(screen.getByText("draft")).toBeTruthy();
});

it("distinguishes loading, empty, unavailable, image, error and code states", () => {
  for (const props of [{ changes: undefined }, { diff: undefined }, { computing: true }])
    expect(insteadOfLines({ ...input, ...props })).toBeTruthy();
  expect(insteadOfLines({ ...input, rendered: false })).toBeNull();
  expect(insteadOfLines({ ...input, file: { ...file, path: "a.ts" } })).toBeNull();
  const view = render(insteadOfLines({ ...input, file: null }));
  expect(screen.getByText("No changed files.")).toBeTruthy();
  view.rerender(insteadOfLines({ ...input, error: new Error("failed diff") }));
  expect(screen.getByText(/failed diff/)).toBeTruthy();
  const binary = { ...diff, targetUnavailableReason: "binary" };
  view.rerender(insteadOfLines({ ...input, diff: binary }));
  fireEvent.click(screen.getByText(/Open in Azure/));
  expect(actions.openExternalUrl).toHaveBeenCalledWith(input.fileUrl);
  view.rerender(insteadOfLines({ ...input, diff: binary, file: { ...file, path: "/a.png" } }));
  expect(screen.getByText("Image")).toBeTruthy();
  view.rerender(insteadOfLines({ ...input, diff: { ...diff, baseUnavailableReason: "unknown" }, fileUrl: null }));
  expect(screen.queryByText(/Open in Azure/)).toBeNull();
  const svg = { ...file, path: "/icon.svg" };
  view.rerender(insteadOfLines({ ...input, svgAsImage: true, file: svg, diff: { ...diff, baseContent: "", targetContent: '<svg viewBox="0 0 1 1"></svg>' } }));
  expect(screen.getByText("SVG:false:true")).toBeTruthy();
  view.rerender(insteadOfLines({ ...input, svgAsImage: true, file: svg, diff: { ...diff, baseContent: '<svg viewBox="0 0 1 1"></svg>', targetContent: "" } }));
  expect(screen.getByText("SVG:true:false")).toBeTruthy();
  expect(insteadOfLines({ ...input, svgAsImage: false, file: svg, diff: { ...diff, baseContent: '<svg></svg>', targetContent: '<svg></svg>' } })).toBeNull();
});

it("identifies a newline change in a renamed file and allows loading a new push", () => {
  const onShow = vi.fn();
  render(<>
    <FileNotices file={{ ...file, originalPath: "old.md" }} stats={{ added: 0, removed: 0 }}
      diff={{ ...diff, baseContent: "a\r\n", targetContent: "a\n" }} composer={null} unplaced={[]} renderThread={vi.fn()} />
    <NewPushNotice onShow={onShow} />
  </>);
  expect(screen.queryByText(/Renamed without/)).toBeNull();
  expect(screen.getByText(/Only line endings/)).toBeTruthy();
  fireEvent.click(screen.getByText(/Show new/));
  expect(onShow).toHaveBeenCalledOnce();
});

it("shows pending count, vote fallback, overlay guidance and shortcut actions", () => {
  const action = vi.fn();
  expect(myVoteLabel(pr, { reviewers: [{ isMe: true, vote: 10 }] } as PullRequestReview)).toBe("Approve");
  expect(myVoteLabel({ ...pr, myVote: 99 }, undefined)).toBe("No vote");
  expect(myVoteLabel({ ...pr, myVote: null } as unknown as typeof pr, undefined)).toBe("No vote");
  const header = (count: number) => <>
    <PrDiffHeader pr={pr} review={undefined} onClose={action} hasOverlay={count > 0}
      pendingCount={count || undefined} onSubmitReview={count === 2 ? undefined : action} />
    <PrDiffShortcutBar showHints unresolved={count} onNextUnresolved={action} />
    <ToggleButton pressed={!!count} onClick={action}>toggle</ToggleButton>
  </>;
  const view = render(header(1));
  fireEvent.click(screen.getByTitle(/open panel/));
  fireEvent.click(screen.getByText(/Submit review \(1\)/));
  fireEvent.click(screen.getByText(/1 active/));
  fireEvent.click(screen.getByText(/All keys/));
  expect(actions.requestHelp).toHaveBeenCalledWith("file-review");
  expect(action).toHaveBeenCalledTimes(3);
  view.rerender(header(0));
  expect(screen.getByText(/0 active/).hasAttribute("disabled")).toBe(true);
  view.rerender(header(2));
  expect(screen.queryByText(/Submit review/)).toBeNull();
});
