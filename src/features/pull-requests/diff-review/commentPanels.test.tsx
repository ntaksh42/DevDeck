import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { demoThreadsFor } from "@/lib/demo/prReview";
import type { PrThread } from "@/lib/azdoCommands";
import { anchorComment, threadsOnVersion, useThreadsOnScreen } from "./commentVersions";
import { useFileThreads } from "./useFileThreads";
import { buildDiffLines } from "./diffModel";
import { MyCommentsPanel, changesAround } from "./MyCommentsPanel";
import { ReviewSidePanel } from "./ReviewSidePanel";

const fetchDiff = vi.hoisted(() => vi.fn());
vi.mock("@/lib/azdoCommands", async original => ({
  ...await original<typeof import("@/lib/azdoCommands")>(),
  getPullRequestFileDiff: fetchDiff,
}));

const pr = demoReviewPullRequests()[0];
const sample = demoThreadsFor(pr.pullRequestId)[0];
const comment = { ...sample.comments[0], isMine: true, isSystem: false, content: "check this" };
const origin = { iterationId: 1, filePath: "/before", rightLine: 1, leftLine: null };
const thread: PrThread = { ...sample, id: 1, filePath: "/after", rightLine: 1, leftLine: null, isResolved: false,
  origin, comments: [comment] };
const iteration = { id: 1, author: null, description: null, createdDate: null, baseCommitId: "base", targetCommitId: "then" };
const latest = { baseCommitId: "base", targetCommitId: "now", files: [], iterationId: 2, compareTo: null };

beforeEach(() => { fetchDiff.mockReset(); });

function setup(threads: PrThread[], current = true, onSetStatus?: (thread: PrThread, status: "active" | "fixed") => Promise<unknown>) {
  const props = { pr, threads, iterations: [iteration], latest: current ? latest : undefined,
    onOpen: vi.fn(), onClose: vi.fn(), onToggleResolved: vi.fn(), onSetStatus };
  render(<QueryClientProvider client={new QueryClient()}>
    <MyCommentsPanel {...props} />
  </QueryClientProvider>);
  const panel = screen.getByRole("complementary");
  return { ...props, panel, key: (key: string, options = {}) => fireEvent.keyDown(panel, { key, ...options }) };
}

it("compares a left-side comment against the latest base commit", async () => {
  fetchDiff.mockResolvedValue({ targetContent: "old", targetUnavailableReason: null });
  setup([{ ...thread, rightLine: null, leftLine: 1, origin: { ...origin, rightLine: null, leftLine: 1 } }]);
  await waitFor(() => expect(fetchDiff).toHaveBeenCalledTimes(2));
  expect(fetchDiff.mock.calls.map(([input]) => input.targetCommitId)).toEqual(["base", "base"]);
});

it("keeps active discussions first and drives them by keyboard and pointer", () => {
  const resolved = { ...thread, id: 2, isResolved: true, rightLine: null, leftLine: 3, origin: null,
    comments: [{ ...comment, author: null, content: null }] };
  const { onOpen, onClose, onToggleResolved, panel, key } = setup([resolved, thread], false);
  expect(document.activeElement).toBe(panel);
  expect(screen.getByText(/Position unknown: the version/)).toBeTruthy();
  const rows = screen.getAllByRole("option");
  expect(rows[0].textContent).toContain("Active");
  for (const modifiers of [{ isComposing: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
    key("Enter", modifiers);
  }
  expect(onOpen).not.toHaveBeenCalled();
  key("ArrowUp");
  expect(screen.getByText("Unknown")).toBeTruthy();
  fireEvent.click(screen.getByText("Reactivate"));
  expect(onToggleResolved).toHaveBeenCalledWith(resolved);
  key("ArrowDown");
  key("R");
  expect(onToggleResolved).toHaveBeenLastCalledWith(thread);
  expect(key("z")).toBe(true);
  fireEvent.keyDown(screen.getByText("Resolve"), { key: "Enter" });
  expect(onOpen).not.toHaveBeenCalled();
  key("Enter");
  expect(onOpen).toHaveBeenCalledWith(thread);
  fireEvent.click(rows[1]);
  fireEvent.doubleClick(rows[1]);
  expect(onOpen).toHaveBeenLastCalledWith(resolved);
  key("Escape");
  expect(onClose).toHaveBeenCalledOnce();
  expect(fetchDiff).not.toHaveBeenCalled();
});

it("selects multiple threads with Space, resolves them with R, and keeps only failed ones selected", async () => {
  const second: PrThread = { ...thread, id: 2, rightLine: 2, comments: [{ ...comment, content: "second" }] };
  const onSetStatus = vi.fn(async (target: PrThread) => {
    if (target.id === 2) throw new Error("boom");
  });
  const { key, onToggleResolved } = setup([thread, second], true, onSetStatus);

  key(" ");
  expect(screen.getByRole("status").textContent).toContain("1 selected");
  key("ArrowDown");
  key(" ");
  expect(screen.getByRole("status").textContent).toContain("2 selected");

  key("R");
  await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Resolved 1; 1 failed (still selected)."));
  expect(onToggleResolved).not.toHaveBeenCalled();
  expect(onSetStatus).toHaveBeenCalledWith(thread, "fixed");
  expect(onSetStatus).toHaveBeenCalledWith(second, "fixed");
  expect(screen.getByRole("status").textContent).toContain("1 selected");
  const checks = screen.getAllByRole("checkbox") as HTMLInputElement[];
  expect(checks.map((c) => c.checked)).toEqual([false, true]);
});

it("does not toggle row selection when Space is pressed on a focused button", () => {
  setup([thread], true, vi.fn());
  const selectChanged = screen.getByRole("button", { name: "Select changed" });
  selectChanged.focus();
  const notCancelled = fireEvent.keyDown(selectChanged, { key: " " });
  expect(notCancelled).toBe(true);
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
});

it("selects only unresolved threads whose commented line changed", async () => {
  const changed: PrThread = { ...thread, id: 10, origin: { ...origin, rightLine: 1 } };
  const unchanged: PrThread = { ...thread, id: 11, origin: { ...origin, rightLine: 2 } };
  const resolved: PrThread = { ...thread, id: 12, isResolved: true, origin: { ...origin, rightLine: 1 } };
  fetchDiff.mockImplementation(async ({ targetCommitId }) => ({
    targetContent: targetCommitId === "then" ? "a\nb\n" : "a-updated\nb\n",
    targetUnavailableReason: null,
  }));
  setup([changed, unchanged, resolved]);
  fireEvent.click(screen.getByRole("button", { name: "Select changed" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Selected 1 changed thread."));
  const checks = screen.getAllByRole("checkbox") as HTMLInputElement[];
  expect(checks.map((c) => c.checked)).toEqual([true, false, false]);
});

it("excludes PR-wide, automated and other authors' comments", () => {
  const { key, onOpen } = setup([{ ...thread, filePath: null }, { ...thread, comments: [{ ...comment, isSystem: true }] },
    { ...thread, comments: [{ ...comment, isMine: false }, comment] }]);
  expect(screen.getByText(/You have no comments/)).toBeTruthy();
  key("Enter");
  expect(onOpen).not.toHaveBeenCalled();
});

it("identifies file-only comments without loading content", () => {
  setup([{ ...thread, origin: null, rightLine: null }]);
  expect(screen.getByText(/whole file/)).toBeTruthy();
  expect(fetchDiff).not.toHaveBeenCalled();
});

it.each([
  ["old", "new", "Changed since your comment"],
  ["old", "old", "Line unchanged since your comment"],
  ["old", null, "The file is no longer in the pull request."],
  [null, "new", "Position unknown: the line was not found in the version you commented on."],
  ["error", "new", "The two versions could not be read."],
  ["old", "error", "The two versions could not be read."],
])("compares %s with %s", async (then, now, message) => {
  fetchDiff.mockImplementation(async ({ targetCommitId }) => {
    const text = targetCommitId === "then" ? then : now;
    if (text === "error") throw new Error("offline");
    return { targetContent: text, targetUnavailableReason: text == null ? "missing" : null };
  });
  setup([thread]);
  expect(screen.getByText("Comparing…")).toBeTruthy();
  expect(await screen.findByText(message)).toBeTruthy();
  expect(fetchDiff).toHaveBeenCalledWith(expect.objectContaining({ filePath: "/before", targetCommitId: "then" }));
  expect(fetchDiff).toHaveBeenCalledWith(expect.objectContaining({ filePath: "/after", targetCommitId: "now" }));
});

it("uses the iteration base for a deleted line and the current path when no rename is known", async () => {
  fetchDiff.mockResolvedValue({ targetContent: "old" });
  setup([{ ...thread, origin: { ...origin, leftLine: 7, rightLine: null, filePath: null } }]);
  expect(await screen.findByText(/Position unknown: the line/)).toBeTruthy();
  expect(fetchDiff).toHaveBeenCalledWith(expect.objectContaining({ filePath: "/after", targetCommitId: "base" }));
  expect(changesAround("a\nb\nc", "a\nb\nx", 2)?.changed).toBe(false);
});

it("leaves text editing alone and selects the next item after removal", () => {
  const onOpen = vi.fn();
  const panel = (items: string[]) => <ReviewSidePanel title="List" items={items} keyOf={s => s}
    renderRow={s => s} initialKey="two" emptyText="Empty" actions={<input />} status="Partial"
    onOpen={onOpen} onClose={vi.fn()} />;
  const { rerender } = render(panel(["one", "two", "three"]));
  expect(screen.getByRole("status").textContent).toBe("Partial");
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
  expect(onOpen).not.toHaveBeenCalled();
  rerender(panel(["one", "three"]));
  expect(screen.getByRole("option", { selected: true }).textContent).toBe("three");
  expect(fireEvent.keyDown(screen.getByRole("complementary"), { key: "x" })).toBe(true);
});

const file = { path: "/after", changeType: "edit", originalPath: null, changeTrackingId: 42 };
const shown = { ...latest, targetCommitId: "then", iterationId: null, files: [file] };
const diff = { filePath: file.path, baseContent: "a\nb\n", targetContent: "a\nb\n", baseUnavailableReason: null, targetUnavailableReason: null };
const newer = { ...diff, baseContent: "extra\na\nb\n", targetContent: "extra\na\nb\n" };
const left = { ...thread, leftLine: 1, rightLine: null, leftLineEnd: 2, rightLineEnd: null };

it("moves old and new ranges independently and collapses a lost endpoint", () => {
  const ranges = [left, { ...thread, rightLineEnd: 2 }];
  const moved = threadsOnVersion(ranges, diff, newer);
  expect(moved[0]).toMatchObject({ leftLine: 2, leftLineEnd: 3, rightLine: null });
  expect(moved[1]).toMatchObject({ rightLine: 2, rightLineEnd: 3, leftLine: null });
  const shortened = threadsOnVersion(ranges, diff, { baseContent: "a\n", targetContent: "a\n" });
  expect(shortened[0].leftLineEnd).toBe(1);
  expect(shortened[1].rightLineEnd).toBe(1);
});

it("keeps anchors off screen until the other revision loads", async () => {
  const client = new QueryClient();
  fetchDiff.mockResolvedValue(diff);
  const { result, rerender } = renderHook(({ loaded }) => useThreadsOnScreen(
    pr, [left], file, shown, { ...latest, files: [file] }, loaded ? newer : undefined,
  ), { initialProps: { loaded: false }, wrapper: ({ children }) =>
    <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  expect(result.current).toMatchObject({ settled: false, threads: [{ leftLine: null }] });
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(result.current.threads[0].leftLine).toBeNull();
  rerender({ loaded: true });
  await waitFor(() => expect(result.current.threads[0].leftLine).toBe(2));
});

it("groups closed comments and toggles the entire line without losing other lines", () => {
  const client = new QueryClient();
  const update = vi.fn();
  const closed = { ...thread, isResolved: true };
  const threads = [{ ...thread, id: 6, filePath: "/other" }, closed, { ...closed, id: 2 }, { ...closed, id: 3, rightLine: null }, { ...thread, id: 4 }];
  const { result, rerender } = renderHook((opened: Set<number>) => useFileThreads({
    pr, file, diff, lines: buildDiffLines(diff.baseContent, diff.targetContent), shown, latest: shown,
    threads, notes: [], filter: "active", openedClosed: [opened, update],
  }), { initialProps: new Set([5]), wrapper: ({ children }) =>
    <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  expect(result.current.closed.byLine.get(0)).toMatchObject({ count: 2, open: false });
  result.current.closed.toggle(99);
  expect(update).not.toHaveBeenCalled();
  result.current.closed.toggle(0);
  const opened = update.mock.calls[0][0](new Set([5]));
  expect(opened).toEqual(new Set([1, 2, 5]));
  rerender(new Set([1]));
  expect(result.current.closed.byLine.get(0)?.open).toBe(true);
  rerender(opened);
  expect(result.current.closed.byLine.get(0)?.open).toBe(true);
  result.current.closed.toggle(0);
  expect(update.mock.calls[1][0](opened)).toEqual(new Set([5]));
});

it("maps comment columns to the correct side and uses latest iteration metadata", async () => {
  const client = new QueryClient();
  fetchDiff.mockResolvedValue(newer);
  const input = {
    client, pr, range: { kind: "all" as const }, file, shown, latest: { ...latest, files: [{ ...file, changeTrackingId: 43 }] }, diff,
    anchor: { leftLine: 1, leftLineEnd: 2, leftOffset: 2, leftOffsetEnd: 3 },
    content: "why", code: "a", label: "line 1",
  };
  expect(await anchorComment({ ...input, anchor: null })).toEqual({ content: "why", filePath: file.path });
  expect(await anchorComment({ ...input, latest: undefined })).toMatchObject({ leftLine: 1 });
  expect(await anchorComment({ ...input, shown: { ...latest, compareTo: 1 } })).toMatchObject({
    iterationId: 2, compareTo: 1, changeTrackingId: 42, leftLine: 1,
  });
  expect(await anchorComment({ ...input, shown: { ...latest, compareTo: null } })).toMatchObject({ compareTo: 0 });
  expect(fetchDiff).not.toHaveBeenCalled();
  expect(await anchorComment(input)).toMatchObject({
    leftLine: 2, leftLineEnd: 3, leftOffset: 2, leftOffsetEnd: 3, iterationId: 2, changeTrackingId: 43,
  });
  expect(await anchorComment({ ...input, anchor: { rightLine: 1, rightLineEnd: 2, rightOffset: 1, rightOffsetEnd: 2 } }))
    .toMatchObject({ rightLine: 2, rightLineEnd: 3, rightOffset: 1, rightOffsetEnd: 2 });
  const lost = await anchorComment({ ...input, anchor: { rightLine: 1, rightLineEnd: 99 },
    range: { kind: "commit", commitId: "123456789" } });
  expect(lost.content).toContain("commit 12345678");
  expect(lost.rightLine).toBeUndefined();
  expect((await anchorComment({ ...input, anchor: {} })).content).toContain("before the latest push");
  expect((await anchorComment({ ...input, latest })).content).toContain("before the latest push");
});

it("skips version lookups when no file is open", () => {
  const client = new QueryClient();
  const { result } = renderHook(() => useFileThreads({
    pr, file: null, diff: undefined, lines: [], shown, latest: { ...latest, files: [file] },
    threads: [thread], notes: [], filter: "all", openedClosed: [new Set(), vi.fn()],
  }), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  expect(result.current.placed.byLine.size).toBe(0);
  expect(fetchDiff).not.toHaveBeenCalled();
});

it("preserves unchanged ranges and includes only this file's pending comments", () => {
  expect(threadsOnVersion([left], diff, diff)[0]).toMatchObject({ leftLine: 1, leftLineEnd: 2 });
  const client = new QueryClient();
  const { result } = renderHook(() => useFileThreads({
    pr, file, diff, lines: buildDiffLines(diff.baseContent, diff.targetContent), shown, latest: shown,
    threads: [thread], filter: "all", openedClosed: [new Set(), vi.fn()],
    notes: [file.path, "/other"].map(filePath => ({
      kind: "pending" as const, id: filePath, filePath, anchor: null, comment: { filePath, content: "draft" },
    })),
  }), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  expect(result.current.placed.byLine.size).toBe(1);
  expect([...result.current.noteById.values()].map(note => note.filePath)).toEqual([file.path]);
});
