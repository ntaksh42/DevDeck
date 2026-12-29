import { act, fireEvent } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { openReview } from "./reviewTestHarness";

const path = "/src/app/dashboard.ts";
const ctrl = { ctrlKey: true };
const shift = { shiftKey: true };

async function unified() {
  localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 2, split: false }));
  const view = await openReview(path);
  const selected = () => [...view.dialog.querySelectorAll(".diff-range-selected")].map((el) => el.textContent).join("");
  const cursor = () => Number(view.dialog.querySelector("[data-diff-cursor]")!.getAttribute("data-diff-line"));
  const textOf = (line: number) => view.dialog.querySelector(`[data-diff-code-line="${line}"]`)!.textContent!;
  /** What stands before the caret in its line. */
  const before = () => {
    const range = document.createRange();
    const caret = view.dialog.querySelector('[data-diff-caret="true"]')!;
    range.selectNodeContents(caret.closest("[data-diff-code-line]")!);
    range.setEndBefore(caret);
    return range.toString();
  };
  return { ...view, selected, cursor, textOf, before };
}

it("selects by word with Ctrl+Shift+Arrow and collapses to the side of the arrow", async () => {
  const { press, selected, cursor, textOf, before } = await unified();
  const text = textOf(cursor());
  press("Home");
  const indent = before();
  expect(indent.trim()).toBe("");
  press("ArrowRight", { ...ctrl, ...shift });
  const word = selected();
  expect(word).toMatch(/^\w+$/);
  press("ArrowRight", { ...ctrl, ...shift });
  expect(selected().length).toBeGreaterThan(word.length);
  press("ArrowLeft");
  expect(selected()).toBe("");
  expect(before()).toBe(indent);
  press("ArrowRight", ctrl);
  expect(before()).toBe(indent + word);
  press("ArrowLeft", ctrl);
  expect(before()).toBe(indent);
  press("End");
  expect(before()).toBe(text);
});

it("goes over the end of the line and selects in columns with Shift+Down", async () => {
  const { press, selected, cursor, textOf, before } = await unified();
  const line = cursor();
  press("End");
  press("ArrowRight");
  expect(cursor()).toBe(line + 1);
  expect(before()).toBe("");
  press("ArrowLeft");
  expect(cursor()).toBe(line);
  expect(before()).toBe(textOf(line));
  press("Home");
  press("ArrowRight");
  const col = before().length;
  press("ArrowDown", shift);
  expect(cursor()).toBe(line + 1);
  expect(selected()).toBe(textOf(line).slice(col) + textOf(line + 1).slice(0, col));
  press("ArrowUp");
  expect(cursor()).toBe(line - 1);
  expect(selected()).toBe("");
});

it("selects to the ends of the file and comments on whole lines without the empty last one", async () => {
  const { dialog, press, review, selected, cursor } = await unified();
  const line = cursor();
  press("Home");
  if (dialog.querySelector('[data-diff-caret="true"]')!.previousSibling) press("Home");
  press("ArrowDown", shift);
  press("c");
  expect(review.getByText(/lines? \d+/i).textContent).toMatch(/on line \d+ \(col 1/);
  press("Escape");
  press("End", { ...ctrl, ...shift });
  const last = cursor();
  expect(last).toBeGreaterThanOrEqual(line);
  expect(selected()).not.toBe("");
  press("Home", { ...ctrl, ...shift });
  expect(cursor()).toBe(0);
});

it("goes on from a selection made with the mouse", async () => {
  const { dialog, press, selected, cursor, textOf } = await unified();
  const line = cursor();
  const cell = dialog.querySelector<HTMLElement>(`[data-diff-code-line="${line}"]`)!;
  fireEvent.mouseDown(dialog.querySelector(`[data-diff-line="${line}"]`)!);
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode()!;
  while (!node.textContent!.trim()) node = walker.nextNode()!;
  const start = textOf(line).indexOf(node.textContent!);
  act(() => window.getSelection()!.setBaseAndExtent(node, 0, node, 2));
  fireEvent.mouseUp(cell);
  press("ArrowRight", shift);
  expect(selected()).toBe(textOf(line).slice(start, start + 3));
  expect(window.getSelection()!.toString()).toBe("");
});

it("copies removed and added lines alike in one column", async () => {
  const writeText = vi.fn(async (_text: string) => {});
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  const { press, textOf, cursor } = await unified();
  press("Home", { ...ctrl, ...shift });
  press("End", { ...ctrl, ...shift });
  press("c", ctrl);
  const lines = writeText.mock.calls[0][0].split("\n");
  expect(lines[lines.length - 1]).toBe(textOf(cursor()));
});
