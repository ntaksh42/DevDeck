import { afterEach, expect, it, test } from "vitest";
import type { PrThread } from "@/lib/azdoCommands";
import { readCodeSelection, threadHighlightRanges, trimDoubleClickSpace } from "./diffTextSelection";

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

function select(first: string, last: string, start = 1, end = 3) {
  const container = document.createElement("div");
  container.innerHTML = first + last;
  document.body.append(container);
  const range = document.createRange();
  range.setStart(container.firstChild!.firstChild!, start);
  range.setEnd(container.lastChild!.firstChild!, end);
  window.getSelection()!.addRange(range);
  return readCodeSelection(container);
}

const cell = (index: number, side = "right") =>
  `<span data-diff-code-line="${index}" data-diff-side="${side}">abcd</span>`;

it("rejects a range spanning two revisions", () => {
  expect(select(cell(0, "left"), cell(1))).toBeNull();
});

it("keeps one-based columns on the old side", () => {
  expect(select(cell(0, "left"), cell(3, "left"))).toEqual({
    startIndex: 0, endIndex: 3, startOffset: 2, endOffset: 4, side: "left",
  });
});

it("orders endpoints by diff index", () => {
  expect(select(cell(3), cell(1))).toEqual({
    startIndex: 1, endIndex: 3, startOffset: 4, endOffset: 2,
  });
});

it("ignores missing and collapsed selections", () => {
  expect(readCodeSelection(null)).toBeNull();
  expect(readCodeSelection(document.body)).toBeNull();
});

it.each([
  ["<span>abcd</span>", cell(1)],
  [cell(0), "<span>abcd</span>"],
  [cell(NaN), cell(1)],
  [cell(1), cell(NaN)],
  [cell(1), cell(1)],
])("ignores invalid endpoints %s %s", (first, last) => {
  expect(select(first, last, 3, 1)).toBeNull();
});

it("clips highlights to each revision and skips whole-line anchors", () => {
  const ranges = threadHighlightRanges([
    { kind: "del", baseLine: 1, targetLine: null, text: "old" },
    { kind: "add", baseLine: null, targetLine: 1, text: "new" },
    { kind: "context", baseLine: 2, targetLine: 2, text: "same" },
    { kind: "context", baseLine: 3, targetLine: 3, text: "" },
  ], [
    {},
    { rightLine: 1, rightOffset: 1, rightOffsetEnd: 1 },
    { leftLine: 1, leftOffset: 2, leftOffsetEnd: 10 },
    { rightLine: 1, rightLineEnd: 3, rightOffset: 2, rightOffsetEnd: 2 },
    { leftLine: 1, leftLineEnd: 2, leftOffset: 1, leftOffsetEnd: 2 },
  ].map((patch, id): PrThread => ({
    id, status: "active", isResolved: false, filePath: "/file.ts", comments: [],
    rightLine: null, rightLineEnd: null, leftLine: null, leftLineEnd: null, ...patch,
  })));
  expect(ranges.get(0)).toEqual([[1, 3], [0, 3]]);
  expect(ranges.get(1)).toEqual([[1, 3]]);
  expect(ranges.get(2)).toEqual([[0, 4], [0, 1]]);
  expect(ranges.has(3)).toBe(false);
});

it("ignores a selection outside the active file", () => {
  select(cell(1), cell(2));
  expect(readCodeSelection(document.createElement("section"))).toBeNull();
});

it("ignores ranges containing only markup", () => {
  const range = document.createRange();
  document.body.append(document.createElement("br"));
  range.selectNodeContents(document.body);
  window.getSelection()!.addRange(range);
  expect(readCodeSelection(document.body)).toBeNull();
});

// CI runs on Linux, where a double-click takes no space: only this test guards the trim there.
test.each([
  ["a forward", 0, 7],
  ["a backward", 7, 0],
])("a double-click drops the trailing space of %s selection", (_, anchor, focus) => {
  const text = document.body.appendChild(document.createTextNode("import x"));
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.setBaseAndExtent(text, anchor, text, focus);
  // jsdom has no Selection.modify.
  const modify = () => selection.extend(text, selection.focusOffset - 1);
  Object.assign(selection, { modify });
  trimDoubleClickSpace(2);
  expect(selection.toString()).toBe("import");
  Reflect.deleteProperty(selection, "modify");
  text.remove();
});
