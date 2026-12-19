import { afterEach, describe, expect, it } from "vitest";
import type { QueryClient } from "@tanstack/react-query";
import type { PrChangedFile, PrThread, ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { splitSuggestions } from "../suggestions";
import { loadCommentDraft, saveCommentDraft } from "../commentDrafts";
import { definitionLines, identifiers } from "./callers";
import { anchorComment, lineMapper, threadsOnVersion } from "./commentVersions";
import { findMovedBlocks, findRepeatedChanges, movedElsewhere, plainRepeats } from "./crossFile";
import { buildDiffLines, pairSplitRows } from "./diffModel";
import { buildFileTree, GENERATED_FOLDER, orderedFiles } from "./fileTree";
import { pixelDifference } from "./ImageDifference";
import { markdownRows } from "./MarkdownDiffView";
import { changesAround } from "./MyCommentsPanel";
import { stepCommit } from "./PrDiffRangeSelect";
import { anchorOf, locateNote, noteThreads, openFindings, readFindings } from "./reviewNotes";
import { suggestedRange } from "./SuggestionBlock";
import { testCounterpart } from "./testCounterpart";

afterEach(() => window.localStorage.clear());

const file = (path: string): PrChangedFile => ({ path, changeType: "edit", originalPath: null });
const thread = (patch: Partial<PrThread>): PrThread => ({
  id: 1, status: "active", isResolved: false, filePath: "/a.ts", rightLine: null, rightLineEnd: null, leftLine: null, leftLineEnd: null, comments: [], ...patch,
});

describe("split pairing", () => {
  it("keeps alike lines together when one is added above them", () => {
    const rows = pairSplitRows(buildDiffLines("const a = load(id);\nconst b = save(a, 1);\n", "log.info('start');\nconst a = load(id, opts);\nconst b = save(a, 2);\n"));
    expect(rows.map((row) => [row.left?.text ?? null, row.right?.text ?? null])).toEqual([
      [null, "log.info('start');"],
      ["const a = load(id);", "const a = load(id, opts);"],
      ["const b = save(a, 1);", "const b = save(a, 2);"],
    ]);
  });
});

describe("whitespace and the final newline", () => {
  it("ignores spaces inside a line only when asked to ignore them everywhere", () => {
    expect(buildDiffLines("foo(a,b)\n", "foo(a, b)\n", { ignoreWhitespace: true })).toHaveLength(2);
    const lines = buildDiffLines("x\nfoo(a,b)\ny\n", "x\nfoo(a, b)\nz\n", { ignoreWhitespace: "all" });
    expect(lines.map((line) => [line.kind, line.baseLine, line.targetLine, line.text])).toEqual([
      ["context", 1, 1, "x"], ["context", 2, 2, "foo(a, b)"], ["del", 3, null, "y"], ["add", null, 3, "z"],
    ]);
  });
  it("marks the side that ends without a newline", () => {
    expect(buildDiffLines("x\n", "x").map((line) => [line.kind, line.noNewline])).toEqual([["del", undefined], ["add", true]]);
    expect(buildDiffLines("a", "b").some((line) => line.noNewline)).toBe(false);
  });
});

describe("lines across versions", () => {
  it("follows a line and gives up on one that changed", () => {
    const move = lineMapper("a\nb\nc\n", "new\na\nB\nc\n");
    expect([move(1), move(2), move(3), move(null)]).toEqual([2, null, 4, null]);
  });
  it("leaves a thread without a line when its line is not in the version shown", () => {
    const latest = { baseContent: "a\n", targetContent: "top\na\nb\n" };
    const [kept, gone] = threadsOnVersion([thread({ rightLine: 2 }), thread({ rightLine: 3 })], latest, { baseContent: "a\n", targetContent: "a\n" });
    expect(kept.rightLine).toBe(1);
    expect(gone.rightLine).toBeNull();
  });
  it("moves a comment written on an earlier version to its line in the latest one", async () => {
    const version = (targetCommitId: string) => ({ baseCommitId: "base", targetCommitId, files: [file("/a.ts")] });
    const diff = { filePath: "/a.ts", baseContent: "", targetContent: "a\nb\n", baseUnavailableReason: null, targetUnavailableReason: null };
    const client = { fetchQuery: async () => ({ ...diff, targetContent: "new\na\nB\n" }) } as unknown as QueryClient;
    const write = (line: number, latest = version("new")) =>
      anchorComment({
        client, pr: {} as ReviewPullRequestSummary, range: { kind: "all" }, file: file("/a.ts"), shown: version("old"), latest, diff,
        anchor: { rightLine: line }, content: "Why?", code: "b", label: "line 2",
      });
    expect(await write(1)).toMatchObject({ rightLine: 2, content: "Why?" });
    const lost = await write(2);
    expect(lost.rightLine).toBeUndefined();
    expect(lost.content).toContain("Why?");
    expect(lost.content).toContain("line 2");
    expect(await write(2, version("old"))).toMatchObject({ rightLine: 2 });
  });
  it("shows what became of a commented line", () => {
    const changed = changesAround("a\ni <= 3\nb\n", "log\na\ni < 3\nb\n", 2);
    expect(changed?.changed).toBe(true);
    expect(changed?.lines.map((line) => line.text)).toEqual(["log", "a", "i <= 3", "i < 3", "b"]);
    expect(changesAround("a\n", "b\n", 9)).toBeNull();
  });
});

describe("private notes", () => {
  it("finds a line again after lines were added above it", () => {
    const anchor = anchorOf(buildDiffLines("", "a\nconst kept = 1;\n"), 1, 1, "right")!;
    expect(anchor).toMatchObject({ side: "right", line: 2, text: "const kept = 1;" });
    expect(locateNote(buildDiffLines("", "x\ny\na\nconst kept = 1;\n"), anchor)).toBe(3);
    expect(locateNote(buildDiffLines("", "a\nconst other = 1;\n"), anchor)).toBeNull();
  });
  it("puts removed lines on the old side whichever side is active", () => {
    const lines = buildDiffLines("a\nb\n", "a\n");
    expect(anchorOf(lines, 1, 1, "right")).toMatchObject({ side: "left", line: 2 });
  });
  it("reads findings from a review result and drops the ones already said", () => {
    const link = (line: number, text: string) => `<a href="https://x.test/pr/1?path=/a.ts&line=${line}" data-ado-comment="${text}">x</a>`;
    const findings = readFindings(`${link(3, "One")}${link(4, "Two")}<a href="https://x.test">no</a>`);
    expect(findings.map((finding) => [finding.anchor.line, finding.content])).toEqual([[3, "One"], [4, "Two"]]);
    const said = thread({ comments: [{ id: 1, parentCommentId: 0, content: "One", author: null, publishedDate: null, isSystem: false, isMine: true, likesCount: 0, isLikedByMe: false }] });
    expect(openFindings(findings, [said], [], []).map((finding) => finding.content)).toEqual(["Two"]);
    expect(openFindings(findings, [said], [findings[1].id], [])).toEqual([]);
  });
  it("keeps each note's card id when another note is removed", () => {
    const lines = buildDiffLines("", "a\nb\n");
    const mark = (id: string, line: number) => ({ kind: "later" as const, id, filePath: "/a.ts", note: "", anchor: { side: "right" as const, line, lineEnd: null, text: "" } });
    const both = noteThreads([mark("x", 1), mark("y", 2)], lines).threads;
    expect(noteThreads([mark("y", 2)], lines).threads[0].id).toBe(both[1].id);
  });
  it("keeps a comment draft until it is cleared", () => {
    saveCommentDraft("k", { text: "half a thought", mentions: [] });
    expect(loadCommentDraft("k")?.text).toBe("half a thought");
    saveCommentDraft("k", null);
    expect(loadCommentDraft("k")).toBeNull();
  });
});

describe("patterns across files", () => {
  const body = ["export function total(items: Item[]) {", "  const sum = items.reduce(add, 0);", "  const rounded = Math.round(sum);", "  return rounded;"];
  it("finds code moved to another file and what changed on the way", () => {
    const corpus = new Map([
      ["/cart.ts", buildDiffLines(`keep\n${body.join("\n")}\n`, "keep\n")],
      ["/money.ts", buildDiffLines("head\n", `head\n${body.join("\n").replace("Math.round(sum)", "Math.floor(sum)")}\n`)],
    ]);
    const blocks = findMovedBlocks(corpus);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ from: { path: "/cart.ts", start: 1, end: 4 }, to: { path: "/money.ts", start: 1, end: 4 }, lines: 4, changed: 1 });
    expect(movedElsewhere(blocks, corpus, "/cart.ts").get(1)).toContain("Moved to /money.ts:2");
  });
  it("groups a rename and sets apart the line that also changed otherwise", () => {
    const call = (name: string, i: number, extra = "") => `const v${i} = ${name}(row${i}${extra});`;
    const lines = buildDiffLines([1, 2, 3, 4].map((i) => call("getName", i)).join("\n"), [1, 2, 3, 4].map((i) => call("getTitle", i, i === 3 ? ", true" : "")).join("\n"));
    const [group] = findRepeatedChanges(new Map([["/a.ts", lines]]));
    expect(group).toMatchObject({ before: "getName", after: "getTitle" });
    expect([group.plain.length, group.mixed.map((line) => line.line)]).toEqual([3, [3]]);
    expect(plainRepeats([group], lines, "/a.ts").size).toBe(6);
  });
});

describe("navigation", () => {
  it("lists generated files last under one heading", () => {
    const rows = buildFileTree([file("/a/package-lock.json"), file("/z/b.ts"), file("/a/Form.Designer.cs"), file("/a/a.ts")]);
    expect(orderedFiles(rows).map((entry) => entry.path)).toEqual(["/a/a.ts", "/z/b.ts", "/a/Form.Designer.cs", "/a/package-lock.json"]);
    expect(rows.filter((row) => row.kind === "folder").map((row) => row.path)).toEqual(["a", "z", GENERATED_FOLDER]);
  });
  it("pairs code with its test, and not with a name that only looks like one", () => {
    const files = [file("/src/cart.ts"), file("/src/tests/cart.test.ts"), file("/src/OrderService.cs"), file("/test/OrderServiceTests.cs"), file("/src/latest.ts"), file("/src/la.ts")];
    expect(testCounterpart(files, "/src/cart.ts")?.path).toBe("/src/tests/cart.test.ts");
    expect(testCounterpart(files, "/test/OrderServiceTests.cs")?.path).toBe("/src/OrderService.cs");
    expect(testCounterpart(files, "/src/la.ts")).toBeNull();
  });
  it("steps through commits oldest first", () => {
    const commits = ["c3", "c2", "c1"].map((commitId) => ({ commitId, shortCommitId: commitId, comment: "", authorName: null, authorDate: null, webUrl: null }));
    expect(stepCommit(commits, { kind: "all" }, 1)).toEqual({ kind: "commit", commitId: "c1" });
    expect(stepCommit(commits, { kind: "commit", commitId: "c1" }, 1)).toEqual({ kind: "commit", commitId: "c2" });
    expect(stepCommit(commits, { kind: "commit", commitId: "c3" }, 1)).toBeNull();
  });
  it("tells declarations from calls", () => {
    const code = "import { load } from './x';\nload(1);\nconst x = load(2);\nexport async function load(id: number) {\n}\nclass A {\n  public int Save(string name)\n  {\n  }\n}\nreturn Save(x);\nvar s = Save(y);";
    expect(definitionLines(code, "load").map((hit) => hit.line)).toEqual([4]);
    expect(definitionLines(code, "Save").map((hit) => hit.line)).toEqual([7]);
    expect(identifiers('const total = sum(items, "text");')).toEqual(["sum", "total", "items"]);
  });
});

describe("other ways to look at a change", () => {
  it("cuts suggestions out of a comment", () => {
    expect(splitSuggestions("Use this:\n```suggestion\nconst a = 1;\n```\nok?")).toEqual([
      { kind: "text", text: "Use this:\n" }, { kind: "suggestion", text: "const a = 1;" }, { kind: "text", text: "\nok?" },
    ]);
    // No line deletes; a blank line is a line.
    expect(splitSuggestions("```suggestion\n```")).toEqual([{ kind: "suggestion", text: null }]);
    expect(splitSuggestions("```suggestion\n\n```")).toEqual([{ kind: "suggestion", text: "" }]);
    expect(splitSuggestions("```ts\nx\n```")).toHaveLength(1);
  });
  it("takes the suggested lines from the new file", () => {
    const lines = buildDiffLines("a\nold\nc\n", "a\nnew\nc\n");
    expect(suggestedRange(thread({ rightLine: 2, rightLineEnd: 3 }), lines)).toEqual({ start: 2, end: 3, text: "new\nc" });
    expect(suggestedRange(thread({ leftLine: 2 }), lines)).toBeNull();
    expect(suggestedRange(thread({ rightLine: 9 }), lines)).toBeNull();
  });
  it("lines up Markdown blocks and keeps fenced code whole", () => {
    const rows = markdownRows("# T\n\nold\n\n```\na\n\nb\n```", "# T\n\nnew\n\n```\na\n\nb\n```");
    expect(rows.map(({ before, after }) => [before?.text, after?.text])).toEqual([
      ["# T", "# T"], ["old", "new"], ["```\na\n\nb\n```", "```\na\n\nb\n```"],
    ]);
    expect(rows[2].after).toMatchObject({ first: 5, last: 9 });
    const shifted = markdownRows("# T\r\n\r\nSame", "# T\n\nNew\n\nSame");
    expect(shifted[shifted.length - 1]).toMatchObject({ before: { first: 3 }, after: { first: 5 } });
  });
  it("counts changed pixels but not compression noise", () => {
    const before = new Uint8ClampedArray([0, 0, 0, 255, 100, 100, 100, 255]);
    const after = new Uint8ClampedArray([255, 0, 0, 255, 105, 100, 100, 255]);
    expect(pixelDifference(before, after).changed).toBe(1);
  });
});
