import { afterEach, expect, it } from "vitest";
import { buildDiffLines } from "./diffModel";
import { jumpBack, MOVES_LINES } from "./keepPlace";
import { cursorAfterGapAction } from "./PrDiffGapBar";

afterEach(() => document.body.replaceChildren());

const NONE = new Map();
const OLD = "one\ntwo words\nthree words\nfour words\n";
const lines = buildDiffLines(OLD, OLD);

/** A pane 100 high whose rows are 20 high, scrolled down by `top`. */
function paneAt(top: number) {
  const pane = document.createElement("div");
  const box = (y: number, height: number) => ({ top: y, bottom: y + height, height }) as DOMRect;
  pane.getBoundingClientRect = () => box(0, 100);
  for (let line = 0; line < 50; line += 1) {
    const row = document.createElement("div");
    row.dataset.diffLine = String(line);
    row.getBoundingClientRect = () => box(line * 20 - top, 20);
    pane.append(row);
  }
  document.body.append(pane);
  return pane;
}
const find = (jump: ReturnType<typeof jumpBack>, now = lines) => (jump?.kind === "find" ? jump.find(now, NONE) : undefined);

it("goes back to the cursor while it is on screen, else to the middle of the pane", () => {
  const many = buildDiffLines("x\n".repeat(50), "x\n".repeat(50));
  const seen = jumpBack(paneAt(0), "/a.ts", many, 1);
  expect(seen).toMatchObject({ kind: "find", path: "/a.ts", keepSelection: true });
  expect(find(seen, many)).toBe(1);
  const away = jumpBack(paneAt(400), "/a.ts", many, 1);
  expect(away).toMatchObject({ keepSelection: false });
  expect(find(away, many)).toBe(22);
});

it("follows the line into a newer version, and takes its place when it is gone", () => {
  const jump = jumpBack(null, "/a.ts", lines, 2);
  const moved = buildDiffLines(OLD, `// new\n${OLD}`);
  expect(moved[find(jump, moved)!].text).toBe("three words");
  const without = buildDiffLines("one\nfour words\n", "one\nfour words\n");
  expect(find(jump, without)).toBe(without.length - 1);
  const replaced = buildDiffLines("a\nb\nc\nd\n", "a\nb\nc\nd\n");
  expect(replaced[find(jump, replaced)!].targetLine).toBe(3);
  expect(find(jump, [])).toBeNull();
});

it("has nowhere to go back to without a file or a line", () => {
  expect(jumpBack(null, undefined, lines, 1)).toBeNull();
  expect(jumpBack(null, "/a.ts", lines, null)).toBeNull();
});

it("moves the cursor out of the lines being folded, and only then", () => {
  expect(cursorAfterGapAction(15, 10, 20, "fold")).toBe(9);
  expect(cursorAfterGapAction(5, 0, 20, "fold")).toBe(20);
  expect(cursorAfterGapAction(30, 10, 20, "fold")).toBe(30);
  expect(cursorAfterGapAction(15, 10, 20, "all")).toBe(15);
  expect(cursorAfterGapAction(null, 10, 20, "fold")).toBeNull();
});

it("goes to the first change of a file that was still loading, and to the top of one without lines", () => {
  const loading = jumpBack(paneAt(0), "/a.ts", [], null);
  expect(find(loading, buildDiffLines("same\nold\n", "same\nnew\n"))).toBe(1);
  expect(find(loading, [])).toBeNull();
});

it("includes code font size and line height in MOVES_LINES so reading place is kept", () => {
  expect(MOVES_LINES.has("codeFontSize")).toBe(true);
  expect(MOVES_LINES.has("codeLineHeight")).toBe(true);
});
