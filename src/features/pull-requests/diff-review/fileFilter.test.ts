import { describe, expect, it } from "vitest";
import type { PrChangedFile, PrThread } from "@/lib/azdoCommands";
import { EMPTY_FILE_FILTER, filterFiles, isThreadShown, quickOpenMatches } from "./fileFilter";
import { nextThreadTarget } from "./usePrDiffKeyboard";

const file = (path: string, changeType = "edit"): PrChangedFile => ({ path, changeType, originalPath: null }) as PrChangedFile;
const thread = (filePath: string, isResolved: boolean, system = false): PrThread =>
  ({
    id: Math.random(),
    status: isResolved ? "fixed" : "active",
    isResolved,
    filePath,
    rightLine: 3,
    leftLine: null,
    comments: [{ isSystem: system }],
  }) as unknown as PrThread;

const files = [file("/src/app/config.ts"), file("/src/app/dashboard.ts", "add"), file("/docs/readme.md", "delete")];

describe("filterFiles", () => {
  it("keeps every file with the empty filter", () => {
    expect(filterFiles(files, EMPTY_FILE_FILTER, [])).toHaveLength(3);
  });
  it("matches path text case-insensitively", () => {
    expect(filterFiles(files, { ...EMPTY_FILE_FILTER, query: "APP/" }, []).map((f) => f.path)).toEqual([
      "/src/app/config.ts",
      "/src/app/dashboard.ts",
    ]);
  });
  it("filters by change kind", () => {
    expect(filterFiles(files, { ...EMPTY_FILE_FILTER, kinds: new Set(["A", "D"]) }, []).map((f) => f.path)).toEqual([
      "/src/app/dashboard.ts",
      "/docs/readme.md",
    ]);
  });
  it("keeps only files with comments the comment filter shows", () => {
    const threads = [thread("/src/app/config.ts", false), thread("/docs/readme.md", true), thread("/src/app/dashboard.ts", false, true)];
    const withComments = { ...EMPTY_FILE_FILTER, withComments: true };
    expect(filterFiles(files, withComments, threads).map((f) => f.path)).toEqual(["/src/app/config.ts", "/docs/readme.md"]);
    expect(filterFiles(files, { ...withComments, comments: "active" }, threads).map((f) => f.path)).toEqual([
      "/src/app/config.ts",
    ]);
  });
});

describe("isThreadShown", () => {
  it("follows the comment filter and hides system-only threads", () => {
    expect(isThreadShown(thread("/a", true), "active")).toBe(false);
    expect(isThreadShown(thread("/a", true), "resolved")).toBe(true);
    expect(isThreadShown(thread("/a", false), "hidden")).toBe(false);
    expect(isThreadShown(thread("/a", false, true), "all")).toBe(false);
  });
});

describe("quickOpenMatches", () => {
  it("ranks file-name matches first and supports in-order letters", () => {
    expect(quickOpenMatches(files, "dash")[0].path).toBe("/src/app/dashboard.ts");
    expect(quickOpenMatches(files, "cfg").map((f) => f.path)).toEqual(["/src/app/config.ts"]);
    expect(quickOpenMatches(files, "zzz")).toEqual([]);
  });
});

describe("nextThreadTarget", () => {
  const has = (paths: string[]) => (f: PrChangedFile) => paths.includes(f.path);
  it("moves within the file first", () => {
    expect(nextThreadTarget([4, 10], 5, 1, files, 0, has([]))).toEqual({ line: 10 });
    expect(nextThreadTarget([4, 10], 5, -1, files, 0, has([]))).toEqual({ line: 4 });
  });
  it("goes to the next or previous file with threads, wrapping", () => {
    expect(nextThreadTarget([4], 5, 1, files, 0, has(["/docs/readme.md"]))).toEqual({ file: files[2], edge: "first" });
    expect(nextThreadTarget([], 0, -1, files, 0, has(["/src/app/dashboard.ts"]))).toEqual({ file: files[1], edge: "last" });
    expect(nextThreadTarget([], 0, 1, files, 0, has([]))).toBeNull();
  });
});
