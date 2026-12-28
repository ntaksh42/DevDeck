import { expect, it, vi } from "vitest";
import type { PrChangedFile } from "@/lib/azdoCommands";
import { arrowStep, edgeLine, type ArrowStep } from "./arrowStep";
import { buildSegments, type DiffLine } from "./diffModel";

const line = (kind: DiffLine["kind"], text: string): DiffLine => ({ kind, text, baseLine: kind === "add" ? null : 1, targetLine: kind === "del" ? null : 1 });
const same = (count: number) => Array.from({ length: count }, (_, at) => line("context", `same ${at}`));
const files = ["/a.ts", "/b.ts", "/c.ts"].map((path) => ({ path, changeType: "edit", originalPath: null }) as PrChangedFile);
// 20 unchanged lines, a change, 20 unchanged lines: 0-16 and 24-40 are folded.
const lines = [...same(20), line("del", "old"), ...same(20)];
const segments = buildSegments(lines);

function page(folded: string[] = []) {
  const pane = document.createElement("div");
  for (const { path } of files) {
    const section = pane.appendChild(document.createElement("section"));
    section.dataset.diffSection = path;
    section.innerHTML = `<button aria-expanded="${!folded.includes(path)}"></button>`;
  }
  return pane;
}

function press(direction: 1 | -1, next: number, options: Partial<ArrowStep> = {}) {
  const jumpTo = vi.fn();
  const handled = arrowStep({
    pane: page(), onePage: true, files, file: files[1], lines, segments, gapsAt: () => new Set(), cursor: 20,
    side: null, waiting: false, writing: false, stepLine: vi.fn(), jumpTo, ...options,
  }, direction, next);
  return { handled, to: jumpTo.mock.calls[0]?.[0] };
}

it("finds the first and last line that are not folded away", () => {
  expect(edgeLine(lines, segments, new Set(), 1, null)).toBe(17);
  expect(edgeLine(lines, segments, new Set(), -1, null)).toBe(23);
  expect(edgeLine(lines, segments, new Set([40]), -1, null)).toBe(40);
  const renamed = same(30);
  expect(edgeLine(renamed, buildSegments(renamed), new Set(), 1, null)).toBeNull();
  const uneven = [line("del", "a"), line("del", "b"), line("add", "c")];
  expect(edgeLine(uneven, buildSegments(uneven), new Set(), -1, "right")).toBe(edgeLine(uneven, buildSegments(uneven), new Set(), -1, "left"));
});

it("goes on into the file above or below at the last line shown", () => {
  const down = press(1, 24, { cursor: 23 });
  expect(down).toMatchObject({ handled: true, to: { kind: "find", path: "/c.ts", align: "nearest" } });
  expect(down.to.find(lines, new Map())).toBe(17);
  const up = press(-1, 16, { cursor: 17, side: "left" });
  expect(up.to).toMatchObject({ path: "/a.ts", side: "left" });
  expect(up.to.find(lines, new Map())).toBe(23);
});

it("stays in the file while there are lines left, in one file, and with nothing to go to", () => {
  expect(press(1, 21).handled).toBe(false);
  expect(press(1, 24, { cursor: 23, gapsAt: () => new Set([40]) }).handled).toBe(false);
  expect(press(1, 24, { cursor: 23, onePage: false }).handled).toBe(false);
  expect(press(1, 24, { cursor: 23, writing: true }).handled).toBe(false);
  expect(press(1, 24, { cursor: 23, file: files[2] }).handled).toBe(false);
  expect(press(1, 24, { cursor: 23, pane: page(["/c.ts"]) }).handled).toBe(false);
});

it("passes over folded files and files without lines, and waits for one being loaded", () => {
  expect(press(1, 24, { cursor: 23, file: files[0], pane: page(["/b.ts"]) }).to.path).toBe("/c.ts");
  expect(press(1, 0, { lines: [], segments: [], cursor: null }).to.path).toBe("/c.ts");
  expect(press(1, 0, { lines: [], segments: [], cursor: null, waiting: true })).toEqual({ handled: true, to: undefined });
});
