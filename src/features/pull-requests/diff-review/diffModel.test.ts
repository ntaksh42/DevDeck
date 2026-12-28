import { describe, expect, it } from "vitest";
import { buildDiffLines, buildSegments, changeStarts, diffStats, isLineEndingOnlyChange, pairSplitRows, enclosingDeclaration, indentUnit, oneSidedChanges } from "./diffModel";
import { buildFileTree, filesByFolder, orderedFiles } from "./fileTree";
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
  const file = (path: string) => ({ path, changeType: "edit", originalPath: null });
  const shown = (paths: string[]) => buildFileTree(paths.map(file)).map((row) => `${"  ".repeat(row.depth)}${row.name}${row.kind === "folder" ? "/" : ""}`);

  it("nests folders, puts them before files and joins those without a branch", () => {
    expect(shown([
      "/swagger.json", "/FiberTests/Initialization.cs", "/FiberTests/NetworkSwitches/NetworkSwitch.cs",
      "/FiberTest1/Transceivers/FiberOpticTransceiverTest.cs",
    ])).toEqual([
      "FiberTest1/Transceivers/",
      "  FiberOpticTransceiverTest.cs",
      "FiberTests/",
      "  NetworkSwitches/",
      "    NetworkSwitch.cs",
      "  Initialization.cs",
      "swagger.json",
    ]);
  });

  it("joins folders below a branch too, and keeps the walk order equal to the rows", () => {
    const paths = ["/src/web/b.ts", "/src/api/v1/x.ts", "/src/api/v1/a/y.ts", "/src/web/a.ts"];
    expect(shown(paths)).toEqual(["src/", "  api/v1/", "    a/", "      y.ts", "    x.ts", "  web/", "    a.ts", "    b.ts"]);
    expect(orderedFiles(buildFileTree(paths.map(file))).map((f) => f.path)).toEqual(["/src/api/v1/a/y.ts", "/src/api/v1/x.ts", "/src/web/a.ts", "/src/web/b.ts"]);
  });

  it("finds the files under each folder at any depth", () => {
    const rows = buildFileTree(["/src/api/v1/a/y.ts", "/src/api/v1/x.ts", "/src/web/a.ts", "/top.ts", "/z/b.ts"].map(file));
    const byFolder = [...filesByFolder(rows)].map(([path, files]) => [path, files.map((f) => f.path)]);
    expect(Object.fromEntries(byFolder)).toEqual({
      src: ["/src/api/v1/a/y.ts", "/src/api/v1/x.ts", "/src/web/a.ts"],
      "src/api/v1": ["/src/api/v1/a/y.ts", "/src/api/v1/x.ts"],
      "src/api/v1/a": ["/src/api/v1/a/y.ts"],
      "src/web": ["/src/web/a.ts"],
      z: ["/z/b.ts"],
    });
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
  it("pairs long rewrites in order before comparing every word of every pair", () => {
    // 100 × 101 pairs are below the cell limit, but together exceed a million characters.
    const values = Array.from({ length: 100 }, (_, i) => "const value" + i + " = " + "item + ".repeat(10));
    const before = values.map(value => value + "old").join("\n");
    const after = ["header", ...values.map(value => value + "updated")].join("\n");
    const rows = pairSplitRows(buildDiffLines(before, after));
    expect(rows).toHaveLength(101);
    expect(rows[0].left?.baseLine).toBe(1);
    expect(rows[0].right?.text).toBe("header");
    expect(rows[100].left).toBeNull();
    expect(rows[100].right?.targetLine).toBe(101);
  });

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

describe("indentUnit", () => {
  it("uses two columns for two-space files", () => {
    expect(indentUnit(buildDiffLines("a\n  b\n    c\n", "a\n  b\n    c\n"))).toBe(2);
  });
  it("stays at four columns when a few lines are aligned off the grid", () => {
    const text = "class A {\n    void B() {\n        x(1,\n          2);\n        y();\n        z();\n        w();\n    }\n}\n";
    expect(indentUnit(buildDiffLines(text, text))).toBe(4);
  });
});

describe("oneSidedChanges", () => {
  const marked = (before: string, after: string) => {
    const lines = buildDiffLines(before, after);
    return [...oneSidedChanges(lines)].map((index) => lines[index].text);
  };
  it("takes changes that only add or only remove, not rewritten lines", () => {
    expect(marked("a\nold\nb\ngone\nc\n", "a\nnew\nb\nc\nadded\n")).toEqual(["gone", "added"]);
  });
  it("leaves a new file in the light color", () => {
    expect(marked("", "a\nb\n")).toEqual([]);
  });
});
