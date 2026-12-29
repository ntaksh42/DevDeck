import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { ClosedCommentMark } from "./ClosedCommentMark";
import { LineEndMarks } from "./LineEndMarks";
import { PrDiffNextFile } from "./PrDiffNextFile";
import { buildDiffLines } from "./diffModel";
import { useLayeredEscape, useRevealComposer } from "./useLayeredEscape";
import { useCopyDiffLink } from "./useCopyDiffLink";
import { fileWebUrl, OPEN_PR_DIFF_REVIEW_EVENT, openPrDiffReview } from "./openPrDiffReview";

const lines = buildDiffLines("old\ncommon\nlast\n", "new\ncommon\n");
const fileUrl = fileWebUrl("https://example.org/pr", "/a b")!;
const input = { fileUrl, lines, cursor: 1, anchor: null, textSelection: null };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("reports clipboard unavailability", async () => {
  vi.stubGlobal("navigator", {});
  const { result } = renderHook(() => useCopyDiffLink(input));
  await act(async () => result.current.copy(false));
  expect(result.current.message).toBe("Copy failed");
});

it("copies selected columns, drops deleted endpoints and falls back to the file", async () => {
  vi.useFakeTimers();
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const { result, rerender } = renderHook((props: Parameters<typeof useCopyDiffLink>[0]) => useCopyDiffLink(props),
    { initialProps: input as Parameters<typeof useCopyDiffLink>[0] });
  const copy = async (whole = false) => act(async () => result.current.copy(whole));
  await copy();
  expect(result.current.message).toBe("Link to line 1 copied");
  rerender({ ...input, anchor: 2 });
  await copy();
  expect(result.current.message).toBe("Link to lines 1-2 copied");
  for (const [startIndex, endIndex, columns] of [[1, 2, 2], [0, 2, 1], [1, 3, 1]]) {
    rerender({ ...input, textSelection: { startIndex, endIndex, startOffset: 2, endOffset: 3 } });
    await copy();
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("lineStartColumn=" + columns));
  }
  for (const cursor of [null, 0]) {
    rerender({ ...input, cursor });
    await copy();
    expect(writeText).toHaveBeenLastCalledWith(fileUrl);
  }
  rerender(input);
  await copy(true);
  expect(result.current.message).toBe("File link copied");
  writeText.mockRejectedValueOnce(new Error("denied"));
  await copy();
  expect(result.current.message).toBe("Copy failed");
  act(() => vi.advanceTimersByTime(2000));
  expect(result.current.message).toBeNull();
  writeText.mockClear();
  rerender({ ...input, fileUrl: fileWebUrl(null, "/a") });
  await copy();
  expect(writeText).not.toHaveBeenCalled();
});

it("drops left-side column offsets and guards out-of-range textSelection indices", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const leftProps: Parameters<typeof useCopyDiffLink>[0] = { ...input, textSelection: { startIndex: 1, endIndex: 1, startOffset: 2, endOffset: 5, side: "left" } };
  const { result, rerender } = renderHook((props: Parameters<typeof useCopyDiffLink>[0]) => useCopyDiffLink(props),
    { initialProps: leftProps });
  await act(async () => result.current.copy(false));
  expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("lineStartColumn=1&lineEndColumn=1"));

  rerender({ ...input, textSelection: { startIndex: 99, endIndex: 100, startOffset: 2, endOffset: 5 } });
  await act(async () => result.current.copy(false));
  expect(writeText).toHaveBeenLastCalledWith(fileUrl);
});

it("opens the review without a return target if the document has no focus", () => {
  const listener = vi.fn();
  window.addEventListener(OPEN_PR_DIFF_REVIEW_EVENT, listener, { once: true });
  vi.spyOn(document, "activeElement", "get").mockReturnValue(null);
  openPrDiffReview(demoReviewPullRequests()[0], "/file");
  expect(listener.mock.calls[0][0].detail).toMatchObject({ filePath: "/file", returnFocus: null });
});

it("dismisses the reply first, skips the agent and requires two separate Escape presses", () => {
  vi.useFakeTimers();
  const leave = vi.fn();
  const close = vi.fn();
  const reply = vi.fn();
  function Review({ top, editor }: { top: boolean; editor: boolean }) {
    const escape = useLayeredEscape(top ? close : null, leave);
    return <div data-diff-review role="dialog" onKeyDown={event => {
      if (!escape.ignore(event) && event.key === "Escape") escape.press();
    }}>
      <div data-agent-panel><textarea /></div>
      {editor && <textarea onKeyDown={event => { event.stopPropagation(); reply(event.key); }} />}
      {escape.hint}
    </div>;
  }
  const { rerender } = render(<Review top editor />);
  const key = (key = "Escape", repeat = false) => fireEvent.keyDown(screen.getByRole("dialog"), { key, repeat });
  key();
  expect(close).toHaveBeenCalledOnce();
  rerender(<Review top={false} editor />);
  key();
  expect(reply).toHaveBeenCalledWith("Escape");
  rerender(<Review top={false} editor={false} />);
  key();
  expect(key("Escape", true)).toBe(false);
  expect(leave).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(2000));
  expect(screen.queryByRole("status")).toBeNull();
  key();
  key("a");
  expect(screen.queryByRole("status")).toBeNull();
  key();
  key();
  expect(leave).toHaveBeenCalledOnce();
});

it("reveals the full composer on the next frame", () => {
  vi.useFakeTimers();
  const current = document.createElement("div");
  current.innerHTML = "<div data-diff-composer></div>";
  const editor = current.querySelector("div")!;
  editor.scrollIntoView = vi.fn();
  renderHook(() => useRevealComposer({ current }, {}));
  renderHook(() => useRevealComposer({ current }, null));
  act(() => vi.advanceTimersByTime(50));
  expect(editor.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
});

it("goes on to the next unviewed file and ends the review after the last one", () => {
  const files = ["a", "b"].map(path => ({ path, originalPath: null, changeType: "edit" }));
  const props = { files, file: files[0], canFinish: false, onNext: vi.fn(), onToggle: vi.fn() };
  const { rerender } = render(<PrDiffNextFile {...props} waiting isViewed={() => false} />);
  const next = () => screen.queryByRole("button");
  fireEvent.click(next()!);
  expect(props.onNext).not.toHaveBeenCalled();
  rerender(<PrDiffNextFile {...props} isViewed={() => false} />);
  expect(next()!.textContent).toContain("Next file");
  fireEvent.click(next()!);
  expect(props.onNext).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("checkbox"));
  expect(props.onToggle).toHaveBeenCalledOnce();
  rerender(<PrDiffNextFile {...props} tight canFinish isViewed={f => f.path === "b"} />);
  expect(next()!.textContent).toBe("Finish review →");
  // Files outside the filter are still to be read.
  rerender(<PrDiffNextFile {...props} isViewed={f => f.path === "b"} />);
  expect(next()!.textContent).toContain("Mark viewed");
  rerender(<PrDiffNextFile {...props} isViewed={() => true} />);
  expect(next()).toBeNull();
});

it("marks only the applicable side, keeping visual annotations out of copied text", () => {
  const closed = { byLine: new Map([[1, { side: "left" as const, count: 1, open: false }]]), toggle: vi.fn() };
  const { rerender } = render(<ClosedCommentMark closed={closed} index={1} half="right" />);
  expect(screen.queryByRole("button")).toBeNull();
  rerender(<ClosedCommentMark closed={closed} index={1} half="left" />);
  const button = screen.getByLabelText("Show 1 closed comment");
  fireEvent.mouseDown(button);
  fireEvent.click(button);
  expect(closed.toggle).toHaveBeenCalledWith(1);
  closed.byLine.set(1, { side: "left", count: 2, open: true });
  rerender(<ClosedCommentMark closed={closed} index={1} half={null} />);
  expect(screen.getByLabelText("Hide 2 closed comments")).toBeTruthy();
  rerender(<ClosedCommentMark closed={closed} index={5} half={null} />);
  rerender(<ClosedCommentMark closed={undefined} index={5} half={null} />);
  rerender(<LineEndMarks line={{ ...lines[1], noNewline: true }} />);
  expect(screen.getByLabelText("No newline at end of file")).toBeTruthy();
  rerender(<LineEndMarks line={lines[0]} />);
  expect(screen.queryByRole("img")).toBeNull();
});
