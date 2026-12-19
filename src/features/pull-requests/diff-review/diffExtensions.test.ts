import { describe, expect, it } from "vitest";
import type { DiffLine } from "./diffModel";
import { buildLineCommentAnchor } from "./PrDiffLineComposer";
import { findSearchHits } from "./PrDiffSearchBar";
import { computeRowWindow, VIRTUALIZE_THRESHOLD } from "./diffWindow";
import { diffRangeKey } from "./PrDiffRangeSelect";
import { isImageFilePath } from "./PrDiffImageView";
import { nextChangeTarget } from "./usePrDiffKeyboard";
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
    expect(anchor.suggestionCode.split("\n")).toHaveLength(3);
  });

  it("anchors on the left side when every selected line is deleted", () => {
    const anchor = buildLineCommentAnchor(SAMPLE_LINES, 1, 2);
    expect(anchor.leftLine).toBe(2);
    expect(anchor.leftLineEnd).toBe(3);
    expect(anchor.rightLine).toBeUndefined();
    expect(anchor.label).toBe("lines 2–3 (removed)");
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

  it("windows large diffs and always includes the pinned cursor", () => {
    const total = VIRTUALIZE_THRESHOLD + 600;
    const win = computeRowWindow(total, 0, 500, 800);
    expect(win.start).toBeLessThanOrEqual(800);
    expect(win.end - win.start).toBeLessThan(120);
    expect(win.end).toBeGreaterThanOrEqual(801);
    expect(win.bottomPadding).toBeGreaterThan(0);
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
