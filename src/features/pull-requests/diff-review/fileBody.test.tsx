import type { ComponentProps } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { PrThread } from "@/lib/azdoCommands";
import { buildDiffLines, indentUnit } from "./diffModel";
import { PrDiffFileView } from "./PrDiffFileView";

type Props = ComponentProps<typeof PrDiffFileView>;
function body(lines = buildDiffLines("same()\n    old\nend", "same()\n    new\nend")): Props {
  return {
    lines, segments: [{ kind: "rows", rows: lines }], expandedGaps: new Set(), onGapAction: vi.fn(),
    cursor: 0, onCallers: vi.fn(), onPickLine: vi.fn(), threadsByLine: new Map(),
    renderThread: thread => "Thread " + thread.id, composerLine: null, composer: "Draft",
    split: true, wrap: false, language: "ts",
    coloring: { base: null, target: null, intraline: new Map(), indentUnit: indentUnit(lines) },
  };
}
const left = { id: 1, leftLine: 1, rightLine: null } as PrThread;
const right = { id: 2, rightLine: 1 } as PrThread;

it.each(["left", "right"] as const)("keeps selection, hits and comment controls on the %s half", side => {
  const props = body();
  props.threadsByLine.set(0, [left, right]);
  props.threadsByLine.set(1, [left]);
  const hit = { line: 0, start: 0, end: 4 };
  const { container } = render(<PrDiffFileView {...props} side={side} searchScope={side === "left" ? "before" : "after"}
    composerLine={0} composing={{ startIndex: 0, endIndex: 0, startOffset: 2, endOffset: 4, side }}
    searchMatches={new Map([[0, [hit]]])} activeSearchHit={hit} onSplitRatio={vi.fn()}
    threadHighlights={{ left: new Map([[0, [[1, 3]]]]), right: new Map() }} />);
  for (const selector of ["mark", ".diff-selected", ".underline"]) {
    const nodes = container.querySelectorAll(selector);
    expect(nodes).toHaveLength(1);
    expect(nodes[0].closest("[data-diff-side]")?.getAttribute("data-diff-side")).toBe(selector === ".underline" ? "left" : side);
  }
  expect(screen.getAllByText("Draft")).toHaveLength(1);
  expect(screen.getAllByText("Thread 1")).toHaveLength(2);
  expect(screen.getByText("Thread 2")).toBeTruthy();
  const row = container.querySelector('[data-diff-side="' + side + '"]')!;
  fireEvent.mouseDown(row, { shiftKey: true });
  fireEvent.mouseDown(row.querySelector("button")!);
  expect(vi.mocked(props.onPickLine).mock.calls).toEqual([[0, false, true, side], [0, true, false, side]]);
  fireEvent.click(row.querySelector("[title^='Possible callers']")!, { ctrlKey: true });
  expect(props.onCallers).toHaveBeenCalledWith("same");
});

it("treats lines selected upwards like the same lines selected downwards", () => {
  const props = body(buildDiffLines("one\ntwo\nthree", "one\ntwo\nthree"));
  const { container } = render(<PrDiffFileView {...props} composerLine={2} composing={{ startIndex: 2, endIndex: 0, startOffset: 3, endOffset: 2, side: "right" }} />);
  const extras = container.querySelector("[data-diff-extras]")!;
  expect(extras.children[0].textContent).toBe("");
  expect(extras.children[1].textContent).toBe("Draft");
  const marked = [...container.querySelectorAll(".diff-selected")];
  expect(marked.map((node) => node.textContent)).toEqual(["ne", "two", "th"]);
  expect(marked.every((node) => node.closest('[data-diff-side="right"]'))).toBe(true);
});

it("marks selected columns across a replacement in unified view", () => {
  const props = body();
  props.threadsByLine.set(2, [right]);
  const view = render(<PrDiffFileView {...props} split={false} composerLine={2}
    composing={{ startIndex: 0, endIndex: 2, startOffset: 1, endOffset: 5 }}
    selectionRange={{ start: 0, end: 2 }} dimmed={new Set([2])} />);
  const row = (i: number) => view.container.querySelector('[data-diff-line="' + i + '"]')!;
  expect(row(0).querySelector(".diff-selected")).toBeTruthy();
  expect(row(1).querySelector(".diff-selected")).toBeNull();
  expect(row(2).querySelector(".diff-selected")).toBeTruthy();
  expect(row(2).classList.contains("opacity-40")).toBe(true);
  fireEvent.mouseDown(row(2));
  expect(props.onPickLine).toHaveBeenCalledWith(2, false, false);
  view.rerender(<PrDiffFileView {...props} composerLine={1} cursor={1}
    composing={{ startIndex: 1, endIndex: 1, startOffset: 5, endOffset: 8 }} />);
  expect(row(1).querySelector(".diff-selected")?.textContent).toBe("old");
  expect(screen.getByText("Draft")).toBeTruthy();
});

it.each([true, false])("pins distant rows on large files (split=%s)", split => {
  const props = body(buildDiffLines("", Array.from({ length: 600 }, (_, i) => "row" + i).join("\n")));
  const view = render(<PrDiffFileView {...props} cursor={450} split={split} wrap />);
  expect(screen.getByText("row450")).toBeTruthy();
  expect(screen.queryByText("row1")).toBeNull();
  view.rerender(<PrDiffFileView {...props} cursor={null} split={split} jumpSeq={2} />);
  expect(screen.getByText("row1")).toBeTruthy();
});

it("shows a folded gap above the following rows", () => {
  const props = body(buildDiffLines("", "added\nlast"));
  props.segments = [{ kind: "gap", id: 1, rows: buildDiffLines("hidden", "hidden") }, ...props.segments];
  render(<PrDiffFileView {...props} cursor={null} />);
  expect(screen.getByText("added")).toBeTruthy();
  expect(screen.queryByText("hidden")).toBeNull();
});
