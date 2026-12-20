import { describe, expect, it } from "vitest";
import { buildDiffLines, buildSegments, changeStarts, diffStats, isLineEndingOnlyChange, pairSplitRows, detectMoves, enclosingDeclaration, indentGuides } from "./diffModel";
import { buildFileTree, orderedFiles } from "./fileTree";
import { nextChange } from "./usePrDiffKeyboard";
import { isViewed, loadViewedMarks, saveViewedMarks, withViewed } from "./viewedStore";
import { placeThreads } from "./threadPlacement";
import type { PrThread } from "@/lib/azdoCommands";

const lines = (count: number, prefix = "line") => Array.from({ length: count }, (_, i) => `${prefix} ${i + 1}`).join("\n") + "\n";

describe("buildDiffLines", () => {
  it("numbers both sides and marks adds and removals", () => {
    const result = buildDiffLines("a\nb\nc\n", "a\nB\nc\nd\n");
    expect(result.map((line) => [line.kind, line.baseLine, line.targetLine, line.text])).toEqual([
      ["context", 1, 1, "a"],
      ["del", 2, null, "b"],
      ["add", null, 2, "B"],
      ["context", 3, 3, "c"],
      ["add", null, 4, "d"],
    ]);
    expect(diffStats(result)).toEqual({ added: 2, removed: 1 });
  });

  it("treats a missing side as an empty file", () => {
    expect(buildDiffLines(null, "x\ny\n").every((line) => line.kind === "add")).toBe(true);
    expect(buildDiffLines("x\n", null)).toEqual([{ kind: "del", baseLine: 1, targetLine: null, text: "x" }]);
  });

  it("ignores line-ending-only differences and reports them", () => {
    expect(buildDiffLines("a\r\nb\r\n", "a\nb\n").every((line) => line.kind === "context")).toBe(true);
    expect(isLineEndingOnlyChange("a\r\nb\r\n", "a\nb\n")).toBe(true);
    expect(isLineEndingOnlyChange("a\n", "b\n")).toBe(false);
  });

  it("can ignore leading and trailing whitespace changes", () => {
    const result = buildDiffLines("  if (x) {\n", "if (x) {  \n", { ignoreWhitespace: true });
    expect(result.every((line) => line.kind === "context")).toBe(true);
  });
});

describe("buildSegments", () => {
  it("folds long unchanged runs and keeps context around changes", () => {
    const base = lines(30);
    const target = base.replace("line 15\n", "changed\n");
    const diff = buildDiffLines(base, target);
    const segments = buildSegments(diff);
    expect(segments.map((segment) => segment.kind)).toEqual(["gap", "rows", "gap"]);
    const shown = segments[1].rows;
    expect(shown[0].baseLine).toBe(12);
    expect(shown[shown.length - 1].baseLine).toBe(18);
  });

  it("keeps lines that carry a comment visible", () => {
    const base = lines(30);
    const diff = buildDiffLines(base, base.replace("line 25\n", "changed\n"));
    const keep = new Set([diff.findIndex((line) => line.targetLine === 3)]);
    const segments = buildSegments(diff, { keep });
    expect(segments[0].kind).toBe("rows");
    expect(segments[0].rows.some((line) => line.targetLine === 3)).toBe(true);
  });

  it("finds where each run of changes starts", () => {
    const diff = buildDiffLines("a\nb\nc\nd\n", "A\nb\nC\nD\n");
    expect(changeStarts(diff)).toEqual([0, 3]);
    expect(nextChange([0, 3], 0, 1)).toBe(3);
    expect(nextChange([0, 3], 3, 1)).toBeNull();
    expect(nextChange([0, 3], 3, -1)).toBe(0);
  });
});

describe("placeThreads", () => {
  const thread = (id: number, rightLine: number | null, leftLine: number | null = null): PrThread => ({
    id,
    status: "active",
    isResolved: false,
    filePath: "/a.ts",
    rightLine,
    rightLineEnd: null,
    leftLine,
    leftLineEnd: null,
    comments: [],
  });

  it("puts a thread under its new-side or removed line and keeps the rest apart", () => {
    const diff = buildDiffLines("a\nb\n", "a\nB\n");
    const { byLine, unplaced } = placeThreads(diff, [thread(1, 2), thread(2, null, 2), thread(3, 99)]);
    expect(byLine.get(2)?.map((t) => t.id)).toEqual([1]);
    expect(byLine.get(1)?.map((t) => t.id)).toEqual([2]);
    expect(unplaced.map((t) => t.id)).toEqual([3]);
  });
});

describe("file tree", () => {
  it("groups files under their folder in a stable order", () => {
    const file = (path: string) => ({ path, changeType: "edit", originalPath: null });
    const tree = buildFileTree([file("/src/b.ts"), file("/README.md"), file("/src/a.ts")]);
    expect(tree.map((row) => (row.kind === "folder" ? `dir:${row.path}` : row.name))).toEqual([
      "README.md",
      "dir:src",
      "a.ts",
      "b.ts",
    ]);
    expect(orderedFiles(tree).map((f) => f.path)).toEqual(["/README.md", "/src/a.ts", "/src/b.ts"]);
  });
});

describe("viewed marks", () => {
  it("evicts legacy entries before low-numbered PRs in a new organization", () => {
    for (let id = 100; id < 300; id++) localStorage.setItem("prDiffViewed:old:repo:" + id, "{}");
    const next = { organizationId: "new", repositoryId: "repo", pullRequestId: 1 };
    saveViewedMarks(next, { "/file": "blob" });
    expect(loadViewedMarks(next)).toEqual({ "/file": "blob" });
    expect(Object.keys(localStorage).filter(k => k.startsWith("prDiffViewed:"))).toHaveLength(200);
    localStorage.clear();
  });

  const pr = { organizationId: "org", repositoryId: "repo", pullRequestId: 7 };

  it("stays viewed across a push that leaves the file alone", () => {
    const file = { path: "/a.ts", contentId: "blob1" };
    const marks = withViewed({}, file, "c1", true);
    expect(isViewed(marks, file, "c2")).toBe(true);
    expect(isViewed(marks, { ...file, contentId: "blob2" }, "c2")).toBe(false);
    // A mark from before content ids still counts at its own commit.
    expect(isViewed({ "/a.ts": "c1" }, file, "c1")).toBe(true);
    expect(isViewed({ "/a.ts": "c1" }, file, "c2")).toBe(false);
  });

  it("round-trips through storage and expires when the file's commit changes", () => {
    const file = { path: "/a.ts" };
    const marks = withViewed({}, file, "c1", true);
    saveViewedMarks(pr, marks);
    const loaded = loadViewedMarks(pr);
    expect(isViewed(loaded, file, "c1")).toBe(true);
    expect(isViewed(loaded, file, "c2")).toBe(false);
    saveViewedMarks(pr, withViewed(loaded, file, "c1", false));
    expect(loadViewedMarks(pr)).toEqual({});
  });
});

describe("pairSplitRows", () => {
  it("zips removed and added runs and keeps context on both sides", () => {
    const lines = buildDiffLines("a\nb\nc\nd\n", "a\nB\nC\nX\nd\n");
    const rows = pairSplitRows(lines);
    expect(rows.map((row) => [row.left?.text ?? null, row.right?.text ?? null])).toEqual([
      ["a", "a"],
      ["b", "B"],
      ["c", "C"],
      [null, "X"],
      ["d", "d"],
    ]);
  });
});

describe("detectMoves", () => {
  it("links a block moved elsewhere but not a line changed in place", () => {
    const base = "function a() {\n  doSomethingImportant();\n}\nkeep\nkeep2\nkeep3\nkeep4\nconst x = 1;\n";
    const target = "function a() {\n}\nkeep\nkeep2\nkeep3\nkeep4\nconst x = 2;\n  doSomethingImportant();\n";
    const lines = buildDiffLines(base, target);
    const moves = detectMoves(lines);
    const removed = lines.findIndex((line) => line.kind === "del" && line.text.includes("doSomething"));
    const added = lines.findIndex((line) => line.kind === "add" && line.text.includes("doSomething"));
    expect(moves.get(removed)).toBe(lines[added].targetLine);
    expect(moves.get(added)).toBe(lines[removed].baseLine);
    expect([...moves.keys()].some((index) => lines[index].text.includes("const x"))).toBe(false);
  });
});

describe("enclosingDeclaration", () => {
  it("finds the function above a line", () => {
    const lines = buildDiffLines("export function load(id: string) {\n  const a = 1;\n  return a;\n}\n", "export function load(id: string) {\n  const a = 1;\n  return a;\n}\n");
    expect(enclosingDeclaration(lines, 1, "typescript")).toBe("export function load(id: string)");
    expect(enclosingDeclaration(lines, 0, null)).toBeNull();
  });

  it("skips functions that already ended, assignments and non-code", () => {
    const code = "function a() {\n  x();\n}\nfunction b() {\n  var p = (Product)obj;\n  y();\n}\n";
    const lines = buildDiffLines(code, code);
    // The line after index 2 is `function b() {` at the top level: nothing encloses it.
    expect(enclosingDeclaration(lines, 2, "typescript")).toBeNull();
    expect(enclosingDeclaration(lines, 4, "csharp")).toBe("function b()");
    const md = buildDiffLines("# Title\n\n3. item one:\ntext\n", "# Title\n\n3. item one:\ntext\n");
    expect(enclosingDeclaration(md, 2, "markdown")).toBe("# Title");
  });
});

describe("indentGuides", () => {
  it("finds the indent step and carries guides through blank lines", () => {
    const text = "class A {\n    void B() {\n        x();\n\n        y();\n    }\n}\n";
    const { unit, levels } = indentGuides(buildDiffLines(text, text));
    expect(unit).toBe(4);
    expect(levels).toEqual([0, 1, 2, 2, 2, 1, 0]);
  });
  it("uses two columns for two-space files", () => {
    expect(indentGuides(buildDiffLines("a\n  b\n    c\n", "a\n  b\n    c\n")).unit).toBe(2);
  });
});

describe("indentGuides majority", () => {
  it("stays at four columns when a few lines are aligned off the grid", () => {
    const text = "class A {\n    void B() {\n        x(1,\n          2);\n        y();\n        z();\n        w();\n    }\n}\n";
    expect(indentGuides(buildDiffLines(text, text)).unit).toBe(4);
  });
});
