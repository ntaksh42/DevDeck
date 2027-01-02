import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { buildDiffSteppers, fileSection, scrollDiffLineIntoView, useDiffPosition, usePendingDiffJump, type PendingDiffJump } from "./useDiffPosition";
import { buildDiffLines } from "./diffModel";
import { demoThreadsFor } from "@/lib/demo/prReview";
import { demoReviewPullRequests } from "@/lib/demo/prData";

function pane() {
  const el = document.createElement("div");
  el.innerHTML = '<section data-diff-section="a"><div data-diff-line="1"></div></section>';
  el.scrollTo = vi.fn((options: ScrollToOptions) => {
    el.scrollTop = options.top ?? 0;
    el.scrollLeft = options.left ?? 0;
  }) as typeof el.scrollTo;
  const row = el.querySelector("div")!;
  row.scrollIntoView = vi.fn();
  return { el, row, ref: { current: el } };
}

it("restores both offsets even if navigation beats the browser scroll event", () => {
  const { el, ref } = pane();
  const { result, rerender } = renderHook((key: string | null) => useDiffPosition(key, 0, ref), { initialProps: "a" });
  act(() => result.current.setCursor(1, "upper"));
  el.scrollTop = 45;
  el.scrollLeft = 23;
  result.current.rememberScroll();
  rerender("b");
  expect(el.scrollTop).toBe(0);
  rerender("a");
  expect([el.scrollTop, el.scrollLeft]).toEqual([45, 23]);
  expect(result.current.cursor).toBe(1);
});

it("places the line a third of the way down without changing horizontal position", () => {
  const { el, row } = pane();
  Object.defineProperty(el, "clientHeight", { value: 90 });
  row.getBoundingClientRect = () => new DOMRect(0, 140, 10, 20);
  el.scrollLeft = 19;
  scrollDiffLineIntoView(el, 1, "upper");
  expect([el.scrollTop, el.scrollLeft]).toEqual([110, 19]);
  scrollDiffLineIntoView(el, 1);
  expect(row.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
  expect(fileSection(null, undefined)).toBeNull();
  expect(fileSection(el, "missing")).toBeNull();
});

it("leaves the page in place while the target is in view and places it a third of the way down otherwise", () => {
  const { el, row } = pane();
  Object.defineProperty(el, "clientHeight", { value: 210 });
  const thread = document.createElement("div");
  thread.dataset.diffThread = "1";
  row.after(thread);
  const jump = (top: number, align: "keep" | "keepThread", threadHeight = 0) => {
    el.scrollTop = 1000;
    row.getBoundingClientRect = () => new DOMRect(0, top, 10, 20);
    thread.getBoundingClientRect = () => new DOMRect(0, top + 20, 10, threadHeight);
    scrollDiffLineIntoView(el, 1, align);
    return el.scrollTop - 1000;
  };
  expect(jump(150, "keep")).toBe(0);
  expect(jump(200, "keep")).toBe(130);
  // Under the bar that names the scope.
  expect(jump(10, "keep")).toBe(-60);
  // Comments that go on below the view count for a jump to them only.
  expect(jump(150, "keep", 100)).toBe(0);
  expect(jump(150, "keepThread", 100)).toBe(80);
  expect(jump(60, "keepThread", 100)).toBe(0);
});

it("moves only on explicit jumps inside the live section", () => {
  const { ref, row } = pane();
  const { result, rerender } = renderHook(({ path, key }: { path: string; key: string | null }) =>
    useDiffPosition(key, null, ref, path), { initialProps: { path: "a", key: "a" as string | null } });
  act(() => result.current.setCursor(1));
  expect(row.scrollIntoView).toHaveBeenCalledOnce();
  rerender({ path: "b", key: "b" });
  rerender({ path: "a", key: "a" });
  expect(row.scrollIntoView).toHaveBeenCalledOnce();
  rerender({ path: "a", key: null });
  act(() => result.current.setCursor(2));
  expect(result.current.cursor).toBeNull();
});

it("retains gap expansion independently of the cursor", () => {
  const { ref, el } = pane();
  const { result } = renderHook(() => useDiffPosition("a", null, ref));
  const gaps = new Set([1]);
  act(() => result.current.setExpandedGaps(gaps));
  act(() => result.current.setExpandedGaps(previous => new Set(previous)));
  expect(result.current.expandedGaps).toEqual(gaps);
  el.scrollTop = 55;
  el.dispatchEvent(new Event("scroll"));
  expect(renderHook(() => useDiffPosition(null, null, ref)).result.current.cursor).toBeNull();
  expect(renderHook(() => useDiffPosition(null, null, { current: null })).result.current.cursor).toBeNull();
});

const lines = buildDiffLines("", "one\ntwo\nthree");
const files = ["a", "b"].map(path => ({ path, changeType: "edit", originalPath: null }));
const sample = demoThreadsFor(demoReviewPullRequests()[0].pullRequestId)[0];
const active = { ...sample, id: 1, filePath: "a", isResolved: false, rightLine: 1,
  comments: [{ ...sample.comments[0], isSystem: false }] };
const other = { ...active, id: 2, filePath: "b", rightLine: null, leftLine: 2 };
const placed = new Map([[2, [active]], [1, [active]]]);

it("waits for the requested path before unfolding a destination", () => {
  const input = {
    setPendingJump: vi.fn(), selectedPath: "a", ready: true, lines, starts: [0, 2],
    segments: [{ kind: "rows" as const, rows: [lines[0]] }, { kind: "gap" as const, id: 1, rows: lines.slice(1) }],
    threadsByLine: placed, setCursor: vi.fn(), setExpandedGaps: vi.fn(), onArrive: vi.fn(),
  };
  const run = (pendingJump: PendingDiffJump | null, ready = true, rows = lines) =>
    renderHook(() => usePendingDiffJump({ ...input, pendingJump, ready, lines: rows }));
  run(null);
  run({ kind: "line", path: "b", line: 1 });
  run({ kind: "line", path: "a", line: 1 }, false);
  expect(input.setCursor).not.toHaveBeenCalled();
  run({ kind: "line", path: "a", line: 1 });
  expect(input.setCursor).toHaveBeenLastCalledWith(1, "upper");
  expect(input.setExpandedGaps.mock.calls[0][0](new Set())).toEqual(new Set([1, 2]));
  run({ kind: "line", path: "a", line: 0, align: "nearest" });
  expect(input.setCursor).toHaveBeenLastCalledWith(0, "nearest");
  run({ kind: "change", path: "a", edge: "last" });
  expect(input.setCursor).toHaveBeenLastCalledWith(2, "upper");
  const missing = { kind: "find" as const, path: "a", find: () => null };
  run(missing);
  expect(input.setCursor).toHaveBeenLastCalledWith(0, "nearest");
  run(missing, true, []);
  expect(input.setCursor).toHaveBeenLastCalledWith(null, "nearest");
  expect(input.onArrive).toHaveBeenLastCalledWith(missing, null);
  expect(input.setPendingJump).toHaveBeenLastCalledWith(null);
});

it("steps locally, crosses files and wraps only through active review threads", () => {
  const input = {
    files, allFiles: files, selectedFile: files[0], starts: [1, 2], cursor: 0, lines, side: null, threadsByLine: placed,
    threads: [active, other], shownThread: () => true, onJumpInFile: vi.fn(), onJumpOtherFile: vi.fn(),
  };
  const local = buildDiffSteppers(input);
  local.moveChange(1);
  local.moveThread(1);
  local.nextActiveComment();
  expect(input.onJumpInFile.mock.calls).toEqual([[1, "keep"], [1, "keepThread"], [1, "keepThread"]]);
  const waiting = buildDiffSteppers({ ...input, cursor: 2, waiting: true });
  waiting.moveChange(1);
  waiting.moveThread(1);
  expect(input.onJumpOtherFile).not.toHaveBeenCalled();
  const end = buildDiffSteppers({ ...input, cursor: 2 });
  end.moveChange(1);
  end.moveThread(1);
  end.nextActiveComment();
  expect(input.onJumpOtherFile.mock.calls.map(([jump]) => jump.kind)).toEqual(["change", "find", "find"]);
  // The file moved to can start or end with a resolved comment, which the way there did not count.
  const across = (direction: 1 | -1) => {
    const onJumpOtherFile = vi.fn();
    buildDiffSteppers({ ...input, cursor: direction === 1 ? 2 : 0, onJumpOtherFile }).moveThread(direction);
    const resolved = { ...active, id: 3, isResolved: true };
    return onJumpOtherFile.mock.calls[0][0].find(lines, new Map([[4, [resolved]], [3, [active]], [2, [active]], [0, [resolved]]]));
  };
  expect([across(1), across(-1)]).toEqual([2, 3]);
  const find = input.onJumpOtherFile.mock.calls[2][0].find;
  expect(find(lines, placed)).toBe(1);
  expect(find(lines, new Map([[0, [{ ...active, id: -1 }]]]))).toBeNull();
  buildDiffSteppers({ ...input, cursor: 2, threads: [active] }).nextActiveComment();
  expect(input.onJumpOtherFile).toHaveBeenLastCalledWith(expect.objectContaining({ path: "a", kind: "find" }));
  const hidden = { ...input, threadsByLine: new Map(), shownThread: () => false, onJumpOtherFile: vi.fn() };
  buildDiffSteppers(hidden).nextActiveComment();
  expect(hidden.onJumpOtherFile).toHaveBeenCalledWith(expect.objectContaining({ path: "a", kind: "find" }));
  const empty = buildDiffSteppers({ ...input, selectedFile: null, files: [], allFiles: [], threadsByLine: new Map(), starts: [] });
  empty.moveChange(-1);
  empty.moveThread(1);
  empty.nextActiveComment();
  const none = buildDiffSteppers({ ...input, threadsByLine: new Map(), threads: [{ ...other, leftLine: null, isResolved: true }] });
  none.moveThread(1);
  none.nextActiveComment();
  expect(input.onJumpOtherFile).toHaveBeenCalledTimes(4);

  const onOutside = vi.fn();
  buildDiffSteppers({
    ...input,
    cursor: 2,
    allFiles: [files[0]],
    allRangeFiles: files,
    threadsByLine: placed,
    threads: [active, other],
    onJumpOtherFile: onOutside,
  }).nextActiveComment();
  expect(onOutside).toHaveBeenCalledWith(expect.objectContaining({ path: "b", kind: "find" }));

  const onOutsideOnly = vi.fn();
  buildDiffSteppers({
    ...input,
    allFiles: [files[0]],
    allRangeFiles: files,
    threadsByLine: new Map(),
    threads: [other],
    onJumpOtherFile: onOutsideOnly,
  }).nextActiveComment();
  expect(onOutsideOnly).toHaveBeenCalledWith(expect.objectContaining({ path: "b", kind: "find" }));
});

it("does not overwrite individual offsets when browsing all files or loading", () => {
  const { ref } = pane();
  for (const [key, path, current] of [[null, null, ref.current], ["a", "a", ref.current], ["a", null, null]] as const) {
    const { result } = renderHook(() => useDiffPosition(key, null, { current }, path));
    result.current.rememberScroll();
    expect(result.current.cursor).toBeNull();
  }
});

it("N and P stay on the half of the split view the cursor is on", () => {
  // Rows: context, -1/+2, context, -4/+5, context.
  const lines = buildDiffLines("a\nold one\nb\nold two\nc", "a\nnew one\nb\nnew two\nc");
  const step = (cursor: number, direction: 1 | -1, side: "left" | "right" | null = "right") => {
    const onJumpInFile = vi.fn();
    const onJumpOtherFile = vi.fn();
    buildDiffSteppers({
      files, allFiles: files, selectedFile: files[0], starts: [1, 4], cursor, lines, side, threadsByLine: new Map(),
      threads: [], shownThread: () => true, onJumpInFile, onJumpOtherFile,
    }).moveChange(direction);
    return onJumpInFile.mock.calls[0]?.[0] ?? onJumpOtherFile.mock.calls[0]?.[0];
  };
  expect(step(1, 1)).toBe(4);
  expect(step(2, 1)).toBe(5);
  expect(step(5, -1)).toBe(2);
  expect(step(4, -1)).toBe(1);
  expect(step(0, 1, "left")).toBe(1);
  expect(step(5, -1, null)).toBe(4);
  // The first added line has no line across from it.
  const uneven = buildDiffLines("a\nfoo(x)\nb", "a\n// note\nfoo(x, y)\nb");
  const input = { files, allFiles: files, selectedFile: files[0], starts: [1], lines: uneven, side: "right" as const, threadsByLine: new Map(), threads: [], shownThread: () => true, onJumpInFile: vi.fn(), onJumpOtherFile: vi.fn() };
  buildDiffSteppers({ ...input, cursor: 0 }).moveChange(1);
  expect(input.onJumpInFile.mock.calls).toEqual([[2, "keep"]]);
  buildDiffSteppers({ ...input, cursor: 2 }).moveChange(-1);
  expect(input.onJumpInFile).toHaveBeenCalledTimes(1);
  expect(step(5, 1)).toEqual({ kind: "change", path: files[1].path, edge: "first", align: "keep", side: "right" });
});
