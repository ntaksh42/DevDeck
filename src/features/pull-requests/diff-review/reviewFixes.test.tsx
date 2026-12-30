import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { buildDiffLines, buildSegments, enclosingDeclaration } from "./diffModel";
import { FileNotices } from "./FileNotices";
import { buildFileTree, changeLetter, fileIndex, orderedFiles } from "./fileTree";
import { expandSegmentsWithGaps, stepGapExpansion } from "./PrDiffGapBar";
import { buildLineCommentAnchor } from "./PrDiffLineComposer";
import { PrDiffFileView } from "./PrDiffFileView";
import { anchorOf, locateNote } from "./reviewNotes";
import { layOutSections, openReview } from "./reviewTestHarness";
import { usePendingDiffJump, type PendingDiffJump } from "./useDiffPosition";
import { nextChangeTarget, nextThreadTarget, nextUnviewedFile } from "./usePrDiffKeyboard";

const file = (path: string, changeType = "edit") => ({ path, changeType, originalPath: null });

describe("lines opened in a gap", () => {
  const before = Array.from({ length: 120 }, (_, i) => `line ${i + 1}`);
  const lines = buildDiffLines(before.join("\n"), ["X", ...before.slice(1, 119), "Y"].join("\n"));
  const hidden = (keep: number[], open: ReadonlySet<number>) =>
    expandSegmentsWithGaps(buildSegments(lines, { keep: new Set(keep) }), open)
      .reduce((sum, chunk) => sum + (chunk.kind === "gapBar" ? chunk.hiddenRows.length : 0), 0);
  const [, gap] = buildSegments(lines);

  it("stay open when a comment splits the gap, and after it is gone", () => {
    const all = stepGapExpansion(new Set(), gap.kind === "gap" ? gap.id : -1, gap.rows.length, "all");
    expect([hidden([], all), hidden([60], all), hidden([], all)]).toEqual([0, 0, 0]);
    const head = stepGapExpansion(new Set(), gap.kind === "gap" ? gap.id : -1, gap.rows.length, "head");
    expect(hidden([], head)).toBe(gap.rows.length - 20);
    // Seven more lines around the comment, none of the opened ones back.
    expect(hidden([60], head)).toBe(gap.rows.length - 27);
  });
});

it("leaves columns out when an end of the selection is on the other side", () => {
  const lines = buildDiffLines("const removed = 1;\nz\n", "x\nz\n");
  const mixed = buildLineCommentAnchor(lines, 0, 2, 12, 2);
  expect(mixed).toMatchObject({ rightLine: 1, rightLineEnd: 2, label: "lines 1–2" });
  // Whole lines: up to the end of the last one.
  expect([mixed.rightOffset, mixed.rightOffsetEnd]).toEqual([1, 2]);
  expect(buildLineCommentAnchor(lines, 1, 2, 1, 2)).toMatchObject({ rightOffset: 1, rightOffsetEnd: 2 });
  expect(buildLineCommentAnchor(lines, 0, 0, 7, 9)).toMatchObject({ leftOffset: 7, leftOffsetEnd: 9 });
});

it("shows and quotes the old text on the left when whitespace is ignored", () => {
  const lines = buildDiffLines("  call(a);\nsame\n", "\tcall(a);\nsame\n", { ignoreWhitespace: true });
  expect(lines[0]).toMatchObject({ kind: "context", text: "\tcall(a);", baseText: "  call(a);" });
  expect(lines[1]).not.toHaveProperty("baseText");
  expect(buildLineCommentAnchor(lines, 0, 0, undefined, undefined, "left").suggestionCode).toBe("  call(a);");
  const anchor = anchorOf(lines, 0, 0, "left")!;
  expect(anchor.text).toBe("  call(a);");
  expect(locateNote(lines, anchor)).toBe(0);

  const hit = { line: 0, start: 1, end: 5 };
  const { container } = render(<PrDiffFileView
    lines={lines} segments={[{ kind: "rows", rows: lines }]} expandedGaps={new Set()} onGapAction={vi.fn()} cursor={null}
    onCallers={vi.fn()} onPickLine={vi.fn()} threadsByLine={new Map()} renderThread={() => null} composerLine={null} composer={null}
    split wrap language={null} searchMatches={new Map([[0, [hit]]])} activeSearchHit={hit}
    coloring={{ base: null, target: null, intraline: new Map(), indentUnit: 4 }}
  />);
  const [left, right] = container.querySelectorAll('[data-diff-code-line="0"]');
  expect([left.textContent, right.textContent]).toEqual(["  call(a);", "\tcall(a);"]);
  expect([...container.querySelectorAll("mark[aria-current]")].map((mark) => mark.textContent)).toEqual(["call", "call"]);
});

it("tells a rename without changes from one with hidden whitespace changes", () => {
  const props = { file: { ...file("/b", "rename, edit"), originalPath: "/a" }, stats: { added: 0, removed: 0 }, composer: null, unplaced: [], renderThread: () => null };
  const diff = { filePath: "/b", baseContent: "a\n", targetContent: "a\n", baseUnavailableReason: null, targetUnavailableReason: null };
  const { rerender } = render(<FileNotices {...props} diff={diff} />);
  expect(screen.getByText(/Renamed without/)).toBeTruthy();
  rerender(<FileNotices {...props} diff={{ ...diff, targetContent: "  a\n" }} />);
  expect(screen.queryByText(/Renamed without/)).toBeNull();
  expect(screen.getByText(/Only whitespace changed/)).toBeTruthy();
  rerender(<FileNotices {...props} diff={{ ...diff, targetContent: "a\r\n" }} />);
  expect(screen.getByText(/Only line endings/)).toBeTruthy();
  expect(screen.queryByText(/Only whitespace changed/)).toBeNull();
});

it("reads change types as whole words", () => {
  expect(["undelete", "delete", "edit, rename", "delete, sourceRename", "add", "edit"].map((type) => changeLetter(type).letter).join(""))
    .toBe("ADRDAM");
});

it("steps on from where a file was when a filter takes it off the list", () => {
  const all = orderedFiles(buildFileTree(["/a", "/b", "/c", "/d"].map((path) => file(path))));
  const left = all.filter(({ path }) => path !== "/c");
  const at = fileIndex(left, all[2]);
  expect(nextUnviewedFile(left, all[2], () => false)?.path).toBe("/d");
  expect(nextChangeTarget([], null, 1, left, at)).toMatchObject({ file: { path: "/d" } });
  expect(nextChangeTarget([], null, -1, left, at)).toMatchObject({ file: { path: "/b" } });
  expect(nextThreadTarget([], null, 1, left, at, () => true)).toMatchObject({ file: { path: "/d" } });
  expect(nextThreadTarget([], null, -1, left, at, () => true)).toMatchObject({ file: { path: "/b" } });
  expect(nextThreadTarget([], null, -1, left, fileIndex(left, null), () => true)).toMatchObject({ file: { path: "/d" } });
});

describe("enclosing declaration", () => {
  const find = (code: string, index: number, language = "typescript") => enclosingDeclaration(buildDiffLines(code, code), index, language);
  it("does not name a block that ended before", () => {
    expect(find("class A {\n  run() {\n  }\n}\nconst x = {\n    a: 1,\n    b: 2,\n};\n", 5)).toBeNull();
  });
  it("looks past the rest of a declaration written over several lines", () => {
    expect(find("export function View({\n  a,\n}: {\n  a: string;\n}) {\n  draw(a);\n}\n", 4)).toBe("export function View(");
    expect(find("public class A\n{\n#if DEBUG\n    int x;\n", 2, "csharp")).toBe("public class A");
    expect(find("def run(\n    a,\n) -> int:\n    return a\n", 2, "python")).toBe("def run(");
  });
});

it("waits for comment lines of another version before jumping to one", () => {
  const lines = buildDiffLines("", "one\ntwo");
  const setCursor = vi.fn();
  function Jump({ jump, settled }: { jump: PendingDiffJump; settled: boolean }) {
    usePendingDiffJump({ pendingJump: jump, setPendingJump: vi.fn(), selectedPath: "a", ready: true, threadsReady: settled, lines, segments: [],
      starts: [0], threadsByLine: settled ? new Map([[1, []]]) : new Map(), setCursor, setExpandedGaps: vi.fn(), onArrive: vi.fn() });
    return null;
  }
  const jump = { kind: "find" as const, path: "a", find: (_lines: unknown, placed: ReadonlyMap<number, unknown>) => [...placed.keys()][0] ?? null };
  const { rerender } = render(<Jump jump={jump} settled={false} />);
  expect(setCursor).not.toHaveBeenCalled();
  rerender(<Jump jump={jump} settled />);
  expect(setCursor).toHaveBeenCalledWith(1, "upper");
});

const showcase = () => demoReviewPullRequests().find((pr) => pr.pullRequestId === 98)!;
const active = (dialog: HTMLElement) => dialog.querySelector("[data-diff-file][aria-current=true]")?.getAttribute("data-diff-file");

it("keeps the comment box and opened lines on the all-files page while scrolling and moving the cursor", async () => {
  const { dialog, press, review } = await openReview("/src/app/dashboard.ts");
  press("a");
  const section = review.getByRole("region", { name: "/src/app/dashboard.ts" });
  const other = () => dialog.querySelector<HTMLElement>("[data-diff-section]")!;
  await waitFor(() => expect(section.querySelector("[data-diff-line]")).toBeTruthy());
  fireEvent.click([...section.querySelectorAll("button")].find((button) => /Show .* unchanged/.test(button.textContent!))!);
  const folds = () => [...section.querySelectorAll("button")].filter((button) => /Fold .* unchanged/.test(button.textContent!)).length;
  expect(folds()).toBe(1);
  press("c");
  const scroll = dialog.querySelector<HTMLElement>("[data-diff-scroll]")!;
  layOutSections(dialog);
  fireEvent.wheel(scroll);
  fireEvent.scroll(scroll);
  const box = review.getByPlaceholderText("Write a comment…");
  expect(active(dialog)).toBe("/src/app/dashboard.ts");
  fireEvent.keyDown(box, { key: "Escape" });
  fireEvent.wheel(scroll);
  fireEvent.scroll(scroll);
  await waitFor(() => expect(active(dialog)).toBe(other().dataset.diffSection));
  expect(folds()).toBe(1);
});

it("goes back to all changes for a comment on a file the shown commit does not have", async () => {
  const { dialog, press, review } = await openReview("/mobile/checkout/cart.ts", showcase());
  const range = () => review.getByLabelText<HTMLSelectElement>("Compare changes");
  await waitFor(() => expect(range().querySelectorAll("option").length).toBeGreaterThan(2));
  press("b");
  press(".");
  await waitFor(() => expect(range().value).toMatch(/^commit:/));
  await waitFor(() => expect(dialog.querySelector("[data-diff-line]")).toBeTruthy());
  const missing = !dialog.querySelector('[data-diff-file="/mobile/checkout/cart.ts"]');
  press("b", { altKey: true });
  fireEvent.keyDown(review.getByRole("complementary", { name: "Check later" }), { key: "Enter" });
  await waitFor(() => expect(active(dialog)).toBe("/mobile/checkout/cart.ts"));
  expect(range().value === "all").toBe(missing);
  expect(missing).toBe(true);
});

it("paints a change on one side only in the stronger color", () => {
  const lines = buildDiffLines("a\nold\nb\ngone\n", "a\nnew\nb\n");
  const { container } = render(<PrDiffFileView
    lines={lines} segments={[{ kind: "rows", rows: lines }]} expandedGaps={new Set()} onGapAction={vi.fn()} cursor={null}
    onCallers={vi.fn()} onPickLine={vi.fn()} threadsByLine={new Map()} renderThread={() => null} composerLine={null} composer={null}
    split={false} wrap language={null} coloring={{ base: null, target: null, intraline: new Map(), indentUnit: 4 }}
  />);
  const strong = [...container.querySelectorAll(".bg-diff-del-word, .bg-diff-add-word")];
  expect(strong.map((row) => row.querySelector("[data-diff-code-line]")?.textContent)).toEqual(["gone"]);
  expect(container.querySelectorAll(".bg-diff-del-line, .bg-diff-add-line")).toHaveLength(2);
});
