import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LaterCard, LaterPanel, PendingCard } from "./ReviewNoteCards";
import { anchorOf, locateNote, noteThreads, useNoteThreads, useReviewNotes, type LaterMark, type PendingComment } from "./reviewNotes";
import { buildDiffLines } from "./diffModel";

const filePath = "/a.ts";
const anchor = { side: "right" as const, line: 1, lineEnd: null, text: "first" };
const mark: LaterMark = { kind: "later", id: "one", filePath, anchor, note: "check" };
const pending: PendingComment = { kind: "pending", id: "two", filePath, anchor, comment: { filePath, content: "draft" } };

const lines = buildDiffLines("first\nsecond", "first\nsecond");

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it("keeps unsaved drafts editable when storage fills and retries on the next write", () => {
  const { result } = renderHook(() => useReviewNotes("pr"));
  const writes = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
  act(() => result.current.addPending(pending));
  expect(result.current.saveFailed).toBe(true);
  const id = result.current.pending[0].id;
  act(() => result.current.editPending(id, "updated"));
  expect(result.current.pending[0]?.comment.content).toBe("updated");
  writes.mockRestore();
  act(() => { result.current.toggleLater(filePath, anchor, lines); });
  expect(result.current.saveFailed).toBe(false);
  const reopened = renderHook(() => useReviewNotes("pr"));
  expect(reopened.result.current.pending[0].comment.content).toBe("updated");
  expect(reopened.result.current.later).toHaveLength(1);
});

it("edits only the requested notes and does not resurrect already sent comments", () => {
  const { result } = renderHook(() => useReviewNotes("pr"));
  act(() => {
    result.current.addPending(pending);
    result.current.addPending(pending);
    result.current.toggleLater(filePath, anchor, lines);
    result.current.toggleLater("/b", anchor, lines);
    result.current.toggleLater(filePath, { ...anchor, side: "left" }, lines);
    result.current.toggleLater(filePath, { ...anchor, line: 2, text: "second" }, lines);
  });
  const [one, two] = result.current.pending;
  const [first, second] = result.current.later;
  act(() => {
    result.current.editPending(two.id, "revised");
    result.current.editLater(first.id, "why");
  });
  expect(result.current.pending.map(item => item.comment.content)).toEqual(["draft", "revised"]);
  expect(result.current.later.map(item => item.note)).toEqual(["why", "", "", ""]);
  const background = renderHook(() => useReviewNotes("pr"));
  act(() => background.result.current.removePending(one.id));
  act(() => {
    expect(result.current.toggleLater(filePath, anchor, lines)).toBeNull();
    result.current.removeLater(second.id);
  });
  expect(result.current.pending.map(item => item.id)).toEqual([two.id]);
  expect(result.current.later).toHaveLength(2);
  act(() => {
    result.current.removePending(two.id);
    for (const item of result.current.later) result.current.removeLater(item.id);
  });
  expect(localStorage.getItem("prDiffNotes:pr")).toBeNull();
});

it.each(["{", "{}", '{"pending":null,"later":false}'])("opens damaged settings %s", raw => {
  localStorage.setItem("prDiffNotes:pr", raw);
  const { result } = renderHook(() => useReviewNotes("pr"));
  expect(result.current.pending).toEqual([]);
  expect(result.current.later).toEqual([]);
});

it("locates the nearest matching line on the requested revision", () => {
  const lines = buildDiffLines("gone\nfirst\n", "first\nnew\nfirst\n\n");
  const old = anchorOf(lines, 0, 0, "right")!;
  expect(old.side).toBe("left");
  expect(anchorOf(lines, 2, 2, "left")?.side).toBe("right");
  expect(anchorOf(lines, 1, 0, "left")).toMatchObject({ line: 2, lineEnd: 1 });
  expect(anchorOf(lines, 9, 9, "left")).toBeNull();
  expect(locateNote(lines, { ...anchor, line: 3 })).toBe(3);
  expect(locateNote(lines, { ...anchor, line: 4, text: "" })).toBe(4);
  expect(locateNote(lines, { ...anchor, text: "new" })).toBeNull();
  const notes = [{ ...mark, anchor: old }, pending];
  const { threads } = noteThreads(notes, lines);
  expect(threads[0].leftLine).toBe(1);
  expect(threads[1].rightLine).toBe(1);
  expect(noteThreads(notes, lines).threads).toEqual(threads);
});

it("folds a private mark, respects composition, and returns focus on completion", () => {
  const props = { mark, autoFocus: true, folded: true, onChange: vi.fn(), onReturnFocus: vi.fn(), onDone: vi.fn(), onLeave: vi.fn() };
  render(<LaterCard {...props} />);
  const input = screen.getByLabelText("Note to self");
  expect(document.activeElement).toBe(input);
  fireEvent.change(input, { target: { value: "edited" } });
  expect(props.onChange).toHaveBeenCalledWith("edited");
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  fireEvent.keyDown(input, { key: "Tab" });
  expect(props.onReturnFocus).not.toHaveBeenCalled();
  for (const key of ["Enter", "Escape"]) fireEvent.keyDown(input, { key });
  fireEvent.blur(input);
  expect(props.onLeave).toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText("Collapse note"));
  expect(screen.getByText("check")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Expand note"));
  fireEvent.click(screen.getByText("Done"));
  expect(props.onDone).toHaveBeenCalledOnce();
  expect(props.onReturnFocus).toHaveBeenCalledTimes(3);
});

it("edits and deletes a pending comment without posting", async () => {
  const props = { note: pending, organizationId: "org", folded: false, onEdit: vi.fn(), onDelete: vi.fn(), onReturnFocus: vi.fn() };
  render(<PendingCard {...props} />);
  fireEvent.click(screen.getByText("Edit"));
  const editor = screen.getByPlaceholderText("Edit pending comment…");
  fireEvent.change(editor, { target: { value: "new text" } });
  fireEvent.click(screen.getByText("Save"));
  await waitFor(() => expect(props.onEdit).toHaveBeenCalledWith("new text"));
  fireEvent.click(await screen.findByText("Delete"));
  expect(props.onDelete).toHaveBeenCalledOnce();
  expect(props.onReturnFocus).toHaveBeenCalledTimes(2);
});

it("shows the source line when the mark has no note and handles Delete", () => {
  const props = { marks: [mark, { ...mark, id: "other", note: "" }], onOpen: vi.fn(), onClose: vi.fn(), onDone: vi.fn() };
  render(<LaterPanel {...props} />);
  expect(screen.getByText("first")).toBeTruthy();
  const panel = screen.getByRole("complementary");
  expect(fireEvent.keyDown(panel, { key: "x" })).toBe(true);
  fireEvent.keyDown(panel, { key: "Delete" });
  expect(props.onDone).toHaveBeenCalledWith(mark);
});

it("keeps unplaced and file-level comments accessible", () => {
  const { result } = renderHook(() => useNoteThreads([mark, { ...pending, anchor: null }], []));
  expect(result.current.threads.map(t => t.rightLine)).toEqual([null, null]);
  expect(result.current.byId.size).toBe(2);
});

it("shows folded summaries without mounting editors", () => {
  render(<>
    <LaterCard mark={mark} folded autoFocus={false} onChange={vi.fn()} onReturnFocus={vi.fn()} onDone={vi.fn()} onLeave={vi.fn()} />
    <PendingCard note={pending} organizationId="org" folded onEdit={vi.fn()} onDelete={vi.fn()} onReturnFocus={vi.fn()} />
  </>);
  expect(screen.getAllByLabelText("Expand note")).toHaveLength(2);
  expect(screen.getByText("check")).toBeTruthy();
  expect(screen.getByText("draft")).toBeTruthy();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("takes off a mark that moved with its line, and only that one", () => {
  const { result } = renderHook(() => useReviewNotes("moved"));
  const before = buildDiffLines("original", "original");
  const after = buildDiffLines("original", "inserted\noriginal");
  act(() => { result.current.toggleLater(filePath, anchorOf(before, 0, 0, "right")!, before); });
  // The new first line has the mark's old number but is another line.
  act(() => { result.current.toggleLater(filePath, anchorOf(after, 0, 0, "right")!, after); });
  expect(result.current.later).toHaveLength(2);
  act(() => { expect(result.current.toggleLater(filePath, anchorOf(after, 1, 1, "right")!, after)).toBeNull(); });
  expect(result.current.later.map((item) => item.anchor.text)).toEqual(["inserted"]);
});
