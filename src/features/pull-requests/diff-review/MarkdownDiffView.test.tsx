import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { isMarkdown, MarkdownDiffView, markdownRows } from "./MarkdownDiffView";

it("keeps fence-like code and blank lines inside a single commentable block", () => {
  const source = ["~~~~js", "~~~", "```", "~~~~more", "", "body", "~~~~  ", "", "next"].join("\r\n");
  const rows = markdownRows(null, source);
  expect(rows.map(row => [row.after?.first, row.after?.last])).toEqual([[1, 7], [9, 9]]);
  expect(markdownRows(source, null).every(row => !row.after)).toBe(true);
  expect(isMarkdown("README.MDX")).toBe(true);
});

it("keeps both revisions' discussions when unchanged paragraphs are merged", () => {
  const onComment = vi.fn();
  const review = { onComment, annotations: [
    { side: "left" as const, first: 1, last: 1, id: "a", content: "old note" },
    { side: "right" as const, first: 1, last: 1, id: "b", content: "new note" },
    { side: "right" as const, first: 2, last: 7, id: "c", content: "orphan" },
  ] };
  const before = "same\n\nold\n\ngone";
  const after = "same\n\nnew";
  const { rerender } = render(<MarkdownDiffView {...{ before, after, review }} split={false} />);
  expect(screen.getAllByText("same")).toHaveLength(1);
  for (const text of ["old note", "new note", "orphan", "After · L2–7"]) expect(screen.getByText(text)).toBeTruthy();
  const button = screen.getByLabelText("Comment on before Markdown, lines 5 to 5");
  expect(fireEvent.mouseDown(button)).toBe(false);
  fireEvent.mouseUp(button);
  fireEvent.click(button);
  expect(onComment).toHaveBeenCalledWith({ side: "left", first: 5, last: 5 }, button);
  rerender(<MarkdownDiffView {...{ before, after, review }} split />);
  expect(screen.getAllByText("same")).toHaveLength(2);
  rerender(<MarkdownDiffView before="old" after={"new\n\nextra"} review={review} split />);
  expect(screen.getByText("extra")).toBeTruthy();
});

it("comments on a selected range only within one side", () => {
  const onComment = vi.fn();
  const { container } = render(<MarkdownDiffView before="old" after={"first\n\nlast"} split
    review={{ annotations: [], onComment }} />);
  const root = screen.getByLabelText("Rendered Markdown diff");
  const first = screen.getByText("first");
  const last = screen.getByText("last");
  const selected = () => screen.queryByLabelText("Comment on selected Markdown");
  const select = (a: Node, b: Node) => {
    const range = document.createRange();
    range.setStart(a, 0);
    range.setEnd(b, 1);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    fireEvent.mouseUp(root);
  };
  fireEvent.pointerDown(root);
  fireEvent.mouseUp(root);
  fireEvent.keyUp(root, { key: "Tab" });
  select(screen.getByText("old"), first);
  expect(selected()).toBeNull();
  select(container, last);
  expect(selected()).toBeNull();
  select(first, root);
  expect(selected()).toBeNull();
  select(first.firstChild!, last.firstChild!);
  expect(selected()).toBeTruthy();
  fireEvent.pointerDown(screen.getByText("first"));
  expect(selected()).toBeNull();
  const range = document.createRange();
  range.setStart(screen.getByText("first"), 0);
  range.setEnd(screen.getByText("last"), 1);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  fireEvent.keyUp(root, { key: "ArrowDown", shiftKey: true });
  const button = selected()!;
  const keyDown = vi.fn();
  document.addEventListener("keydown", keyDown);
  for (const key of ["Enter", " ", "Tab"]) fireEvent.keyDown(button, { key });
  document.removeEventListener("keydown", keyDown);
  expect(keyDown).toHaveBeenCalledOnce();
  fireEvent.click(button);
  expect(onComment).toHaveBeenCalledWith({ side: "right", first: 1, last: 3 }, button);
  expect(selected()).toBeNull();
});

it("anchors consecutive paragraph lines together", () => {
  expect(markdownRows("one\ntwo", null)).toEqual([
    { before: { first: 1, last: 2, text: "one\ntwo" }, after: null },
  ]);
});

it("marks the block of the cursor line for the diff to scroll to", () => {
  const review = { annotations: [], onComment: vi.fn() };
  const view = (before: string, after: string, side: "left" | "right", line: number) => (
    <MarkdownDiffView before={before} after={after} split={false} review={review} cursor={{ side, line, index: 7 }} />
  );
  const { container, rerender } = render(view("", "first\n\nsecond\n", "right", 3));
  const marked = () => container.querySelector('[data-diff-line="7"]')?.textContent;
  expect(marked()).toContain("second");
  rerender(view("", "first\n\nsecond\n\n", "right", 4));
  expect(marked()).toContain("second");
  // A removed blank line before a block that is drawn only as the new one.
  rerender(view("a\n\n\nb", "a\n\nb", "left", 3));
  expect(marked()).toContain("b");
});
