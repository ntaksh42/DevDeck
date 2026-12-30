import { fireEvent, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { expect, it, vi } from "vitest";
import { openReview } from "./reviewTestHarness";

const drawn = vi.hoisted(() => ({ lines: [] as unknown[], lists: 0, corpusDone: false }));
// Every drawn half of a row holds one of these, and it is not memoized itself.
vi.mock("./LineEndMarks", () => ({ LineEndMarks: ({ line }: { line: unknown }) => { drawn.lines.push(line); return null; } }));
vi.mock("./PrDiffFileList", () => ({ PrDiffFileList: () => { drawn.lists += 1; return null; } }));
vi.mock("./useDiffCorpus", async (original) => {
  const modules = await original<typeof import("./useDiffCorpus")>();
  return {
    ...modules,
    useDiffCorpus(...args: Parameters<typeof modules.useDiffCorpus>) {
      const corpus = modules.useDiffCorpus(...args);
      useEffect(() => {
        drawn.corpusDone = corpus.done;
      }, [corpus.done]);
      return corpus;
    },
  };
});

/** Resolves once the background reads and the syntax colors no longer draw anything. */
async function settle() {
  await waitFor(() => expect(drawn.corpusDone).toBe(true), { timeout: 10_000 });
  let before = -1;
  await waitFor(() => {
    const now = drawn.lines.length + drawn.lists;
    const quiet = now === before;
    before = now;
    expect(quiet).toBe(true);
  }, { interval: 400, timeout: 10_000 });
  drawn.lines = [];
  drawn.lists = 0;
}

it.each([false, true])("redraws only the rows the cursor leaves and enters (all files: %s)", async (allFiles) => {
  localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 2, allFiles }));
  const { dialog, press } = await openReview();
  await settle();
  const cursorLine = () => dialog.querySelector("[data-diff-cursor]")?.getAttribute("data-diff-line");
  const from = cursorLine();
  press("ArrowDown");
  expect(cursorLine()).not.toBe(from);
  expect(new Set(drawn.lines).size).toBeGreaterThan(0);
  // Two rows, each with at most an old and a new line.
  expect(new Set(drawn.lines).size).toBeLessThanOrEqual(4);
  expect(drawn.lists).toBe(0);
});

it("still draws the file list again when a file is marked viewed", async () => {
  const { press } = await openReview();
  await settle();
  press("v");
  expect(drawn.lists).toBeGreaterThan(0);
});

it("extends the selection from the line the cursor is on after moving", async () => {
  const { dialog, press } = await openReview();
  press("ArrowDown");
  press("ArrowDown");
  const at = Number(dialog.querySelector("[data-diff-cursor]")!.getAttribute("data-diff-line"));
  // The handlers of rows drawn before the moves must use the current cursor.
  fireEvent.mouseDown(dialog.querySelector(`[data-diff-line="${at - 2}"]`)!, { shiftKey: true });
  // An unchanged line is marked on the half in use, which may be the mirrored one.
  const marked = [...dialog.querySelectorAll("[data-diff-line], [data-diff-line-mirror]")].filter((row) => row.className.includes("bg-primary/15"));
  expect(marked.map((row) => Number(row.getAttribute("data-diff-line") ?? row.getAttribute("data-diff-line-mirror")))).toEqual(expect.arrayContaining([at - 2, at - 1, at]));
});

it("moves and selects with the caret within the cursor row without redrawing other rows and switches split side with Alt+Arrow", async () => {
  const { dialog, press } = await openReview();
  await settle();
  const cursorEl = () => dialog.querySelector("[data-diff-cursor]");
  const initialSide = cursorEl()?.getAttribute("data-diff-side");
  expect(dialog.querySelectorAll('[data-diff-caret="true"]')).toHaveLength(1);
  press("ArrowRight");
  press("ArrowRight");
  expect(dialog.querySelectorAll('[data-diff-caret="true"]')).toHaveLength(1);
  expect(cursorEl()?.getAttribute("data-diff-side")).toBe(initialSide);
  expect(new Set(drawn.lines).size).toBeLessThanOrEqual(2);
  expect(drawn.lists).toBe(0);
  press("ArrowRight", { shiftKey: true });
  press("ArrowRight", { shiftKey: true });
  expect(dialog.querySelectorAll(".diff-range-selected").length).toBeGreaterThan(0);
  expect(new Set(drawn.lines).size).toBeLessThanOrEqual(2);
  press("End");
  expect(dialog.querySelectorAll(".diff-range-selected")).toHaveLength(0);
  press("Home");
  press(initialSide === "left" ? "ArrowRight" : "ArrowLeft", { altKey: true });
  expect(cursorEl()?.getAttribute("data-diff-side")).not.toBe(initialSide);
});
