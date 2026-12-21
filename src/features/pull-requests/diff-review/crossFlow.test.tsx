import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { buildDiffLines } from "./diffModel";
import { findRepeatedChanges } from "./crossFile";
import { RepeatedChangesPanel } from "./CrossFilePanels";
import { useCrossFile } from "./useCrossFile";

const calls = (name: string, extra = "") =>
  [1, 2, 3, 4].map(i => "const v" + i + " = " + name + "(row" + i + (i === 3 ? extra : "") + ");").join("\n");
const renamed = buildDiffLines(calls("getName"), calls("getTitle", ", true"));
const lines = new Map([
  ["/rename", renamed],
  ["/other", buildDiffLines(calls("square"), calls("double"))],
]);
const corpus = { lines, done: true, partial: false, failed: false, stats: new Map(), remaining: 0 };
const loading = { ...corpus, done: false };
const groups = findRepeatedChanges(lines);

it("waits for all files, reuses marks and dims only simple replacements", () => {
  const { result, rerender } = renderHook((input) => useCrossFile(input, false), { initialProps: loading });
  rerender(corpus);
  const marks = () => result.current.lineMarks("/same", buildDiffLines("same", "same"));
  expect(marks().dimmed).toBeUndefined();
  expect(result.current.repeated).toEqual([]);
  act(() => result.current.setDimRepeats(true));
  expect(result.current.lineMarks("/rename", renamed).dimmed?.size).toBe(6);
  expect(marks().dimmed?.size).toBe(0);
});

it("opens the mixed replacement first and supports direct selection and dimming", () => {
  const onOpen = vi.fn(), onDimmed = vi.fn();
  const panel = (state: typeof corpus) => <RepeatedChangesPanel corpus={state} groups={state.done ? groups : []}
    dimmed={false} onDimmed={onDimmed} onOpen={onOpen} onClose={vi.fn()} />;
  const view = render(panel(loading));
  expect(screen.getByText(/Looking for repeated/)).toBeTruthy();
  view.rerender(panel(corpus));
  fireEvent.click(screen.getByRole("checkbox"));
  expect(onDimmed).toHaveBeenCalledWith(true);
  const list = screen.getByRole("listbox");
  fireEvent.keyDown(list, { key: "Enter" });
  expect(onOpen).toHaveBeenCalledWith("/rename", groups[0].mixed[0].index);
  fireEvent.click(screen.getByText(/getTitle\(row1/));
  expect(onOpen).toHaveBeenLastCalledWith("/rename", groups[0].plain[0].index);
  fireEvent.keyDown(list, { key: "ArrowDown" });
  fireEvent.keyDown(list, { key: "Enter" });
  expect(onOpen).toHaveBeenLastCalledWith("/other", groups[1].plain[0].index);
});

it("ignores whitespace and changes exceeding the word comparison limit", () => {
  const input = new Map([
    ["a", buildDiffLines("one ".repeat(1100), "two ".repeat(1100))],
    ["b", buildDiffLines(" \nold\n common", "x\n  \n  common")],
  ]);
  expect(findRepeatedChanges(input)).toEqual([]);
});
