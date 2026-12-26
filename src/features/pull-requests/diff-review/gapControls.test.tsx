import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { DiffLine, DiffSegment } from "./diffModel";
import {
  expandSegmentsWithGaps, nearestExpandedGapToFold, nearestGapToExpand,
  PrDiffGapBar, stepGapExpansion,
} from "./PrDiffGapBar";

const lines = Array.from({ length: 100 }, (_, i): DiffLine => ({
  kind: "context", baseLine: i + 1, targetLine: i + 1,
  text: i === 0 ? "function run() {" : "  go();",
}));
const gap = (id: number, end: number): DiffSegment => ({ kind: "gap", id, rows: lines.slice(id, end) });
const middle = gap(20, 60);
const segments: DiffSegment[] = [gap(0, 10), middle, gap(70, 99)];
const partial = stepGapExpansion(new Set(), 20, 40, "tail");
const full = stepGapExpansion(partial, 20, 40, "head");

it("chooses the closest gap, respecting file edges and partial expansion", () => {
  const choose = (cursor: number | null) => nearestGapToExpand(lines, segments, new Set(), cursor);
  expect(choose(null)).toMatchObject({ id: 0, action: "all" });
  expect(choose(11)).toMatchObject({ id: 0 });
  expect(choose(19)).toMatchObject({ id: 20, action: "head" });
  expect(choose(61)).toMatchObject({ id: 20, action: "tail" });
  expect(choose(99)).toMatchObject({ id: 70, action: "head" });
  expect(nearestGapToExpand(lines, [middle], new Set(), 0)?.action).toBe("tail");
  expect(nearestGapToExpand(lines, [middle], partial, 0)?.action).toBe("all");
  expect(nearestGapToExpand(lines, [middle], full, 0)).toBeNull();
  expect(nearestGapToExpand(lines, [gap(5, 5)], new Set(), null)).toBeNull();
  expect(nearestGapToExpand([], [gap(0, 1)], new Set(), null)?.id).toBe(0);
});

it("folds the nearest expanded region even after the file changes", () => {
  expect(expandSegmentsWithGaps([middle], new Set())).toMatchObject([{ kind: "gapBar", partial: false }]);
  const expanded = stepGapExpansion(full, 0, 10, "all");
  expect(nearestExpandedGapToFold(lines, segments, new Set(), 3)).toBeNull();
  expect(nearestExpandedGapToFold(lines, segments, expanded, null)?.id).toBe(0);
  expect(nearestExpandedGapToFold(lines, segments, expanded, 19)).toEqual({ id: 20, totalRows: 40, action: "fold" });
  expect(nearestExpandedGapToFold(lines, segments, expanded, 80)?.id).toBe(20);
  expect(nearestExpandedGapToFold([], [middle], full, null)?.id).toBe(20);
  expect(nearestExpandedGapToFold(lines, [], full, 0)).toBeNull();
  expect(expandSegmentsWithGaps([middle], full).map(c => c.kind)).toEqual(["foldBar", "rows"]);
  expect(expandSegmentsWithGaps([middle], partial).map(c => c.kind)).toEqual(["gapBar", "rows"]);
  // A split gap keeps the lines opened in either part.
  expect(expandSegmentsWithGaps([gap(20, 40)], partial).map(c => c.kind)).toEqual(["gapBar"]);
  expect(expandSegmentsWithGaps([gap(40, 60)], partial).map(c => c.kind)).toEqual(["foldBar", "rows"]);
});

it("offers both directions, reveal all, and refold with the original row count", () => {
  const onGapAction = vi.fn();
  const props = { lines, indexOf: new Map(lines.map((line, i) => [line, i])), language: "typescript", onGapAction };
  const chunk = { kind: "gapBar" as const, id: 1, totalRows: 60, hiddenRows: lines.slice(1, 41),
    partial: true, canHead: true, canTail: true };
  const { rerender } = render(<PrDiffGapBar {...props} chunk={chunk} />);
  expect(screen.getByText(/function run/)).toBeTruthy();
  for (const name of [/20 lines down/, /20 lines up/, /Show 40/, /Fold expanded/]) {
    fireEvent.click(screen.getByRole("button", { name }));
  }
  expect(onGapAction.mock.calls).toEqual(["head", "tail", "all", "fold"].map(action => [1, 60, action]));
  rerender(<PrDiffGapBar {...props} language={null} indexOf={new Map()} chunk={{
    ...chunk, partial: false, canHead: false, canTail: false, hiddenRows: [lines[1]],
  }} />);
  expect(screen.getByText("Show 1 unchanged line")).toBeTruthy();
  for (const totalRows of [1, 2]) {
    rerender(<PrDiffGapBar {...props} chunk={{ kind: "foldBar", id: 1, totalRows }} />);
    fireEvent.click(screen.getByRole("button", { name: /Fold/ }));
    expect(onGapAction).toHaveBeenLastCalledWith(1, totalRows, "fold");
  }
});
