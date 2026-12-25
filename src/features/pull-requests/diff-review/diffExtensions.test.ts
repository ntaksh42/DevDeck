import { describe, expect, it } from "vitest";
import type { DiffLine } from "./diffModel";
import { enclosingDeclarationEntry } from "./diffModel";
import { buildLineCommentAnchor } from "./PrDiffLineComposer";
import { findSearchHits } from "./PrDiffSearchBar";
import { findGlobalDiffMatches } from "./PrDiffGlobalSearch";
import {
  expandSegmentsWithGaps,
  nearestExpandedGapToFold,
  nearestGapToExpand,
  stepGapExpansion,
} from "./PrDiffGapBar";
import { pickLineThread } from "./PrDiffThread";
import { computeRowWindow, OVERSCAN_ROWS, VIRTUALIZE_THRESHOLD } from "./diffWindow";
import { diffRangeKey } from "./PrDiffRangeSelect";
import { isImageFilePath } from "./PrDiffImageView";
import { scrollDiffLineIntoView } from "./useDiffPosition";
import { nextChangeTarget, nextUnviewedFile } from "./usePrDiffKeyboard";
import { threadHighlightRanges } from "./diffTextSelection";

const SAMPLE_LINES: DiffLine[] = [
  { kind: "context", baseLine: 1, targetLine: 1, text: "import { foo } from './foo';" },
  { kind: "del", baseLine: 2, targetLine: null, text: "const oldVal = 1;" },
  { kind: "del", baseLine: 3, targetLine: null, text: "const oldVal2 = 2;" },
  { kind: "add", baseLine: null, targetLine: 2, text: "const newVal = 10;" },
  { kind: "add", baseLine: null, targetLine: 3, text: "const newVal2 = 20;" },
  { kind: "context", baseLine: 4, targetLine: 4, text: "export const sum = newVal + newVal2;" },
];

describe("buildLineCommentAnchor", () => {
  it("anchors an unchanged line on the old file when the left side is picked", () => {
    const lines = [{ kind: "context" as const, text: "a", baseLine: 4, targetLine: 6 }];
    expect(buildLineCommentAnchor(lines, 0, 0, undefined, undefined, "left")).toMatchObject({ leftLine: 4 });
    expect(buildLineCommentAnchor(lines, 0, 0)).toMatchObject({ rightLine: 6 });
  });

  it("builds a single-line right anchor", () => {
    const anchor = buildLineCommentAnchor(SAMPLE_LINES, 3, 3);
    expect(anchor.rightLine).toBe(2);
    expect(anchor.rightLineEnd).toBeUndefined();
    expect(anchor.leftLine).toBeUndefined();
    expect(anchor.suggestionCode).toBe("const newVal = 10;");
  });

  it("builds a multi-line right range anchor even when reversed", () => {
    const anchor = buildLineCommentAnchor(SAMPLE_LINES, 5, 3);
    expect(anchor.rightLine).toBe(2);
    expect(anchor.rightLineEnd).toBe(4);
    expect(anchor.label).toBe("lines 2–4");
    expect([anchor.rightOffset, anchor.rightOffsetEnd]).toEqual([1, SAMPLE_LINES[5].text.length + 1]);
    expect(anchor.suggestionCode.split("\n")).toHaveLength(3);
  });

  it("uses only target text for suggestions spanning a replacement", () => {
    const anchor = buildLineCommentAnchor(SAMPLE_LINES, 0, 5, undefined, undefined, "right");
    expect(anchor.suggestionCode).toBe(SAMPLE_LINES.filter((line) => line.targetLine != null).map((line) => line.text).join("\n"));
  });

  it("anchors on the left side when every selected line is deleted", () => {
    const anchor = buildLineCommentAnchor(SAMPLE_LINES, 1, 2);
    expect(anchor.leftLine).toBe(2);
    expect(anchor.leftLineEnd).toBe(3);
    expect(anchor.rightLine).toBeUndefined();
    expect(anchor.label).toBe("lines 2–3 (removed)");
    expect([anchor.leftOffset, anchor.leftOffsetEnd]).toEqual([1, SAMPLE_LINES[2].text.length + 1]);
  });

  it("carries 1-based column offsets when an inline text range is selected", () => {
    const anchor = buildLineCommentAnchor(SAMPLE_LINES, 3, 3, 7, 13);
    expect(anchor.rightLine).toBe(2);
    expect(anchor.rightOffset).toBe(7);
    expect(anchor.rightOffsetEnd).toBe(13);
    expect(anchor.label).toBe("line 2 (col 7–13)");
  });
});

describe("threadHighlightRanges", () => {
  it("maps 1-based thread column offsets to 0-based inline highlight ranges", () => {
    const ranges = threadHighlightRanges(SAMPLE_LINES, [
      {
        id: 1,
        status: "active",
        isResolved: false,
        filePath: "/a.ts",
        rightLine: 2,
        rightLineEnd: 2,
        rightOffset: 7,
        rightOffsetEnd: 13,
        leftLine: null,
        leftLineEnd: null,
        comments: [],
      },
    ]);
    expect(ranges.get(3)).toEqual([[6, 12]]);
  });
});

describe("findSearchHits", () => {
  it("keeps literal punctuation and original offsets across case folding", () => {
    const lines = [{ ...SAMPLE_LINES[0], text: "İ.foo.FOO" }];
    expect(findSearchHits(lines, ".foo", false)).toEqual([
      { line: 0, start: 1, end: 5 }, { line: 0, start: 5, end: 9 },
    ]);
    expect(findSearchHits(lines, "", false)).toEqual([]);
  });

  it("matches case-insensitively by default and respects caseSensitive", () => {
    expect(findSearchHits(SAMPLE_LINES, "NEWVAL", false).map(hit => hit.line)).toEqual([3, 4, 5, 5]);
    expect(findSearchHits(SAMPLE_LINES, "NEWVAL", true)).toEqual([]);
    expect(findSearchHits(SAMPLE_LINES, "newVal", true).map(hit => hit.line)).toEqual([3, 4, 5, 5]);
  });
});

describe("computeRowWindow", () => {
  it("renders all rows below the threshold", () => {
    const win = computeRowWindow(100, 0, 600, null);
    expect(win).toEqual({ start: 0, end: 100, topPadding: 0, bottomPadding: 0 });
  });

  it("windows large diffs and centers the window around a pinned jump target", () => {
    const total = VIRTUALIZE_THRESHOLD + 800;
    const win = computeRowWindow(total, 0, 500, 800);
    expect(win.start).toBeLessThanOrEqual(800);
    expect(win.end - win.start).toBeLessThan(2 * OVERSCAN_ROWS + 40);
    expect(win.end).toBeGreaterThanOrEqual(801);
    expect(Math.abs(800 - (win.start + win.end) / 2)).toBeLessThanOrEqual(2);
    expect(win.bottomPadding).toBeGreaterThan(0);
  });
});

describe("scrollDiffLineIntoView", () => {
  it("centers the target line vertically without altering horizontal scroll", () => {
    const container = document.createElement("div");
    const row = document.createElement("div");
    row.setAttribute("data-diff-line", "12");
    container.appendChild(row);

    Object.defineProperty(container, "clientHeight", { value: 400 });
    container.scrollTop = 100;
    container.scrollLeft = 75;
    container.getBoundingClientRect = () => ({ top: 50, height: 400 } as DOMRect);
    row.getBoundingClientRect = () => ({ top: 410, height: 20 } as DOMRect);

    scrollDiffLineIntoView(container, 12, "center");

    // Pane center = 50 + 200 = 250; row center = 410 + 10 = 420 -> +170 scrollTop
    expect(container.scrollTop).toBe(270);
    expect(container.scrollLeft).toBe(75);
  });

  it("uses block: nearest for non-centered line steps", () => {
    const container = document.createElement("div");
    const row = document.createElement("div");
    row.setAttribute("data-diff-line", "4");
    let blockArg: ScrollLogicalPosition | undefined;
    row.scrollIntoView = (arg) => {
      if (arg && typeof arg === "object") blockArg = arg.block;
    };
    container.appendChild(row);

    scrollDiffLineIntoView(container, 4, "nearest");
    expect(blockArg).toBe("nearest");
  });
});

describe("diffRangeKey & isImageFilePath", () => {
  it("formats range keys distinctly", () => {
    expect(diffRangeKey({ kind: "all" })).toBe("all");
    expect(diffRangeKey({ kind: "iteration", iterationId: 3, compareTo: 1 })).toBe("iter:3:1");
    expect(diffRangeKey({ kind: "commit", commitId: "abc123" })).toBe("commit:abc123");
  });

  it("detects common image extensions", () => {
    expect(isImageFilePath("/assets/logo.PNG")).toBe(true);
    expect(isImageFilePath("/assets/diagram.svg")).toBe(true);
    expect(isImageFilePath("/src/app.ts")).toBe(false);
  });
});

describe("nextChangeTarget", () => {
  const files = [
    { path: "/a.ts", changeType: "edit", originalPath: null },
    { path: "/b.ts", changeType: "edit", originalPath: null },
  ];

  it("moves within the file first, then steps into adjacent files", () => {
    expect(nextChangeTarget([2, 8], 2, 1, files, 0)).toEqual({ line: 8 });
    expect(nextChangeTarget([2, 8], 8, 1, files, 0)).toEqual({ file: files[1], edge: "first" });
    expect(nextChangeTarget([2, 8], 8, 1, files, 1)).toBeNull();
    expect(nextChangeTarget([2, 8], 2, -1, files, 1)).toEqual({ file: files[0], edge: "last" });
    expect(nextChangeTarget([2, 8], 2, -1, files, 0)).toBeNull();
  });
});

describe("nextUnviewedFile & pickLineThread", () => {
  const files = [
    { path: "/a.ts", changeType: "edit", originalPath: null },
    { path: "/b.ts", changeType: "edit", originalPath: null },
    { path: "/c.ts", changeType: "edit", originalPath: null },
  ];

  it("wraps around to find the next unviewed file and returns undefined when all are viewed", () => {
    const viewed = new Set(["/a.ts", "/c.ts"]);
    expect(nextUnviewedFile(files, files[2], (f) => viewed.has(f.path))).toEqual(files[1]);
    viewed.add("/b.ts");
    expect(nextUnviewedFile(files, files[0], (f) => viewed.has(f.path))).toBeUndefined();
  });

  it("prefers an active thread over a resolved thread on the same line", () => {
    const resolved = {
      id: 1, status: "fixed" as const, isResolved: true, filePath: "/a.ts",
      rightLine: 2, rightLineEnd: null, leftLine: null, leftLineEnd: null, comments: [],
    };
    const active = { ...resolved, id: 2, status: "active" as const, isResolved: false };
    expect(pickLineThread([resolved, active])?.id).toBe(2);
    expect(pickLineThread([resolved])?.id).toBe(1);
    expect(pickLineThread([])).toBeNull();
  });
});

describe("partial gap expansion & re-folding", () => {
  const gapRows: DiffLine[] = Array.from({ length: 50 }, (_, i) => ({
    kind: "context",
    baseLine: i + 10,
    targetLine: i + 10,
    text: `const line${i} = ${i};`,
  }));
  const segments = [
    { kind: "rows" as const, rows: [SAMPLE_LINES[3]] },
    { kind: "gap" as const, id: 1, rows: gapRows },
    { kind: "rows" as const, rows: [SAMPLE_LINES[4]] },
  ];

  it("reveals 20 lines from head/tail, promotes to full when exhausted, and folds back", () => {
    let open = stepGapExpansion(new Set(), 1, 50, "head", 20);
    expect(open.size).toBe(20);
    const chunks = expandSegmentsWithGaps(segments, open, 20);
    const bar = chunks.find((c) => c.kind === "gapBar");
    expect(bar && bar.kind === "gapBar" ? bar.hiddenRows.length : 0).toBe(30);

    open = stepGapExpansion(open, 1, 50, "tail", 20);
    expect(open.size).toBe(40);

    open = stepGapExpansion(open, 1, 50, "head", 20);
    expect(open.size).toBe(50);
    expect(expandSegmentsWithGaps(segments, open, 20).some((c) => c.kind === "foldBar")).toBe(true);

    const allLines = [SAMPLE_LINES[3], ...gapRows, SAMPLE_LINES[4]];
    expect(nearestExpandedGapToFold(allLines, segments, open, 0)?.id).toBe(1);
    open = stepGapExpansion(open, 1, 50, "fold", 20);
    expect(open.size).toBe(0);
    expect(nearestGapToExpand(allLines, segments, open, 0)).toEqual({ id: 1, totalRows: 50, action: "head" });
  });
});

describe("enclosingDeclarationEntry & findGlobalDiffMatches", () => {
  it("returns the enclosing declaration text, lineIndex and lineNumber", () => {
    const codeLines: DiffLine[] = [
      { kind: "context", baseLine: 10, targetLine: 10, text: "export function compute(x: number) {" },
      { kind: "add", baseLine: null, targetLine: 11, text: "  return x * 2;" },
    ];
    expect(enclosingDeclarationEntry(codeLines, 0, "typescript")).toEqual({
      text: "export function compute(x: number)",
      lineIndex: 0,
      lineNumber: 10,
    });
  });

  it("searches across multiple files with changedOnly and caseSensitive filters", () => {
    const corpus = [
      { path: "/a.ts", lines: SAMPLE_LINES },
      { path: "/b.ts", lines: SAMPLE_LINES },
    ];
    const all = findGlobalDiffMatches(corpus, "newval", { caseSensitive: false, changedOnly: false });
    // Two of the lines hold the word twice; every occurrence is a hit.
    expect(all).toHaveLength(8);
    const changed = findGlobalDiffMatches(corpus, "newVal", { caseSensitive: true, changedOnly: true });
    expect(changed).toHaveLength(4);
    expect(changed.slice(0, changed.length).every((m) => m.kind !== "context")).toBe(true);
    expect(all.fileCount).toBe(2);
    expect(all.slice(2, 4)).toEqual(all.slice(0, 6).slice(2, 4));
    expect(all.slice(7, 45)).toHaveLength(1);
  });
});
