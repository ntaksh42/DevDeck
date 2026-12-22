import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { PrThread } from "@/lib/azdoCommands";
import { threadsOnVersion } from "./commentVersions";
import { buildDiffLines, diffStats } from "./diffModel";
import { sideHighlightRanges } from "./threadPlacement";
import { FileNotices } from "./FileNotices";
import { prepareDiff } from "./prepareDiff";
import { searchPattern } from "./searchQuery";

const regex = { caseSensitive: false, wholeWord: false, regex: true };

describe("rewritten files", () => {
  const file = (name: string, size: number) => Array.from({ length: size }, (_, index) => `  ${name} value ${index};`).join("\n");

  it("compares a large file in which every line changed without a long wait", () => {
    const started = performance.now();
    const { stats } = prepareDiff({ baseContent: file("old", 6000), targetContent: file("new", 6000) }, false);
    expect(stats).toEqual({ added: 6000, removed: 6000 });
    // It took 15 s when the time grew with the square of the lines.
    expect(performance.now() - started).toBeLessThan(4000);
  });
});

describe("notices of files without lines", () => {
  const notice = (baseContent: string | null, targetContent: string | null, changeType: string) => render(
    <FileNotices
      file={{ path: "/pkg/__init__.py", originalPath: null, changeType, contentId: null, changeTrackingId: null }}
      diff={{ filePath: "/pkg/__init__.py", baseContent, targetContent, baseUnavailableReason: null, targetUnavailableReason: null }}
      stats={diffStats(buildDiffLines(baseContent, targetContent))}
      composer={null} unplaced={[]} renderThread={() => null}
    />,
  ).container.textContent;

  it.each([[null, "", "add"], ["", null, "delete"]] as const)("says that an added or deleted empty file is empty (%j → %j)", (base, target, type) => {
    expect(notice(base, target, type)).toBe("This file is empty.");
  });

  it("says nothing of the kind about a file with lines", () => {
    expect(notice(null, "a\n", "add")).toBe("");
    expect(notice("", "a\n", "edit")).toBe("");
  });
});

describe("comments moved to another version", () => {
  const thread = (over: Partial<PrThread>): PrThread => ({
    id: 1, status: "active", isResolved: false, filePath: "/a.ts", rightLine: null, rightLineEnd: null, leftLine: null, leftLineEnd: null, origin: null, comments: [], ...over,
  });
  const marks = (moved: PrThread, base: string, target: string) => {
    const { left, right } = sideHighlightRanges(buildDiffLines(base, target), [moved]);
    return [...left.values(), ...right.values()].flat();
  };

  it("does not mark the first line with the columns of a last line that is gone", () => {
    const old = "const first = 1;\nlast();\n";
    const now = "const first = 1;\n";
    const right = threadsOnVersion([thread({ rightLine: 1, rightLineEnd: 2, rightOffset: 1, rightOffsetEnd: 6 })],
      { baseContent: "", targetContent: old }, { baseContent: "", targetContent: now })[0];
    expect(right).toMatchObject({ rightLine: 1, rightLineEnd: 1 });
    expect(marks(right, "", now)).toEqual([]);
    const left = threadsOnVersion([thread({ leftLine: 1, leftLineEnd: 2, leftOffset: 1, leftOffsetEnd: 6 })],
      { baseContent: old, targetContent: "" }, { baseContent: now, targetContent: "" })[0];
    expect(left).toMatchObject({ leftLine: 1, leftLineEnd: 1 });
    expect(marks(left, now, "")).toEqual([]);
  });

  it("keeps the columns when both ends are still there", () => {
    const moved = threadsOnVersion([thread({ rightLine: 1, rightLineEnd: 2, rightOffset: 7, rightOffsetEnd: 5 })],
      { baseContent: "", targetContent: "const a;\nlast();\n" }, { baseContent: "", targetContent: "new\nconst a;\nlast();\n" })[0];
    expect(moved).toMatchObject({ rightLine: 2, rightLineEnd: 3 });
    expect(marks(moved, "", "new\nconst a;\nlast();\n")).toEqual([[6, 8], [0, 4]]);
  });
});

describe("regular expressions that could freeze the search", () => {
  it.each(["(a+)+$", "((a+))+$", "((?:a|b)*c?)*$", "(?:(a{2,})b?)+$", "(?<x>a*)*$", "(a+){2,}$"])("refuses %s", (pattern) => {
    expect(searchPattern(pattern, regex)).toBeNull();
  });

  it.each(["([+*])+", "([a+])*x", "\\(a+\\)+", "(ab)+", "(a+)b", "(a+)?", "(a+){2}", "((a)(b))+", "[(]a+[)]+", "foo|bar+"])("runs %s", (pattern) => {
    expect(searchPattern(pattern, regex)).toBeInstanceOf(RegExp);
  });
});
