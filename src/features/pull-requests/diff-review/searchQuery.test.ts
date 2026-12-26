import { describe, expect, it } from "vitest";
import { findInText, matchFile, matchesGlobs, parseSearch, snippetStart } from "./searchQuery";

const file = (path: string, originalPath: string | null = null) => ({ path, originalPath });
const match = (path: string, query: string, original: string | null = null) => matchFile(file(path, original), parseSearch(query));
const marked = (path: string, query: string) => match(path, query)!.ranges.map((index) => path[index]).join("");

describe("parseSearch", () => {
  it("splits words, exclusions and a line number, and reads backslashes as slashes", () => {
    expect(parseSearch("  App\\Cart !test -*.snap :42 ")).toEqual({ terms: ["app/cart"], excludes: ["test", "*.snap"], line: 42 });
    expect(parseSearch("cart.ts:7")).toEqual({ terms: ["cart.ts"], excludes: [], line: 7 });
    expect(parseSearch("! -")).toEqual({ terms: [], excludes: [], line: null });
  });
});

describe("matchFile", () => {
  it("needs every word and no excluded one", () => {
    expect(match("/src/diff/cart.test.ts", "diff test")).not.toBeNull();
    expect(match("/src/diff/cart.ts", "diff test")).toBeNull();
    expect(match("/src/diff/cart.test.ts", "cart !test")).toBeNull();
  });
  it("understands globs on the name or the path", () => {
    expect(match("/src/a/sync_fetch.rs", "*.rs")).not.toBeNull();
    expect(match("/src/a/sync_fetch.rs", "src/**/sync*")).not.toBeNull();
    expect(match("/src/a/fetch.ts", "*.rs")).toBeNull();
    expect(match("/src/a.snap", "a !*.snap")).toBeNull();
  });
  it("finds a renamed file by its old path and says so", () => {
    expect(match("/src/new.ts", "old.ts", "/src/old.ts")).toMatchObject({ viaOriginal: true });
    expect(match("/src/new.ts", "new", "/src/old.ts")).toMatchObject({ viaOriginal: false });
  });
  it("ranks an exact name, then the shorter name, above a path match, above scattered letters", () => {
    const score = (path: string) => match(path, "cart")!.score;
    expect(score("/a/cart.ts")).toBeGreaterThan(score("/a/cart.test.ts"));
    expect(score("/a/cart.test.ts")).toBeGreaterThan(score("/cart/index.ts"));
    expect(score("/cart/index.ts")).toBeGreaterThan(score("/c/a/r/t.ts"));
  });
  it("prefers scattered letters in the name over the first ones in the path", () => {
    expect(marked("/client/config.ts", "cfg")).toBe("cfg");
    expect(match("/client/config.ts", "cfg")!.ranges[0]).toBe("/client/".length);
  });
  it("marks the matched characters", () => {
    expect(marked("/src/dashboard.ts", "dash .ts")).toBe("dash.ts");
  });
});

it("keeps folder boundaries around **", () => {
  expect(matchesGlobs("/src/async.ts", "src/**/sync*")).toBe(false);
  expect(matchesGlobs("/src/sync.ts", "src/**/sync*")).toBe(true);
  expect(matchesGlobs("/src/a/b/sync.ts", "src/**/sync*")).toBe(true);
});

it("tests include and exclude globs of the PR search", () => {
  expect(matchesGlobs("/src/app/a😀.ts", "a?.ts")).toBe(true);
  expect(matchesGlobs("/src/app/a😀.ts", "!a?.ts")).toBe(false);
  expect(matchesGlobs("/src/app/a😀x.ts", "a?.ts")).toBe(false);
  expect(matchesGlobs("/src/a.ts", "")).toBe(true);
  expect(matchesGlobs("/src/a.ts", "*.ts, !*.test.ts")).toBe(true);
  expect(matchesGlobs("/src/a.test.ts", "*.ts, !*.test.ts")).toBe(false);
  expect(matchesGlobs("/docs/a.md", "!docs/**")).toBe(false);
});

describe("findInText", () => {
  const options = { caseSensitive: false, wholeWord: false, regex: false };
  const spans = (text: string, query: string, extra = {}) => findInText(text, query, { ...options, ...extra })?.map(({ start, end }) => text.slice(start, end));
  it("finds every occurrence, as text, whole words or a pattern", () => {
    expect(spans("a.b A.B axb", "a.b")).toEqual(["a.b", "A.B"]);
    expect(spans("cart carts Cart", "cart", { wholeWord: true })).toEqual(["cart", "Cart"]);
    expect(spans("v1 v22", "v\\d+", { regex: true })).toEqual(["v1", "v22"]);
    expect(spans("abc", "x*", { regex: true })).toEqual([]);
  });
  it("refuses a pattern that could freeze the window", () => {
    expect(findInText("a", "(a+)+$", { ...options, regex: true })).toBeNull();
    expect(findInText("a", "(\\w*\\s*){2,}x", { ...options, regex: true })).toBeNull();
    expect(findInText("ab", "(ab)+", { ...options, regex: true })).not.toBeNull();
  });
  it("refuses counts nested around a repeat, which multiply, but not a single one", () => {
    for (const pattern of ["((a+){2}){2}b", "(((a+){2}){2}){2}b", "((a+){1,2}){2}b", "((x|(a+){2}y?)z?){2}", "(((a|ab){2}){0,2}){2}c", "((a{1,99}){2}){2}b"]) {
      expect(findInText("a", pattern, { ...options, regex: true }), pattern).toBeNull();
    }
    expect(spans("a1 b22 c", "(\\w\\d+ ?){2}", { regex: true })).toEqual(["a1 b22 "]);
    expect(spans("1.2.3 ff00", "(\\d+\\.){2}\\d+|((?:f){2}){2}", { regex: true })).toEqual(["1.2.3"]);
    expect(spans("at 10:20:30 11:22:33", "((\\d{1,2}:){2}\\d{2} ?){2}", { regex: true })).toEqual(["10:20:30 11:22:33"]);
    expect(findInText("ababab", "((ab){2}){2}", { ...options, regex: true })).not.toBeNull();
  });
  it("returns null for a pattern that does not compile", () => {
    expect(findInText("a", "(", { ...options, regex: true })).toBeNull();
  });
});

it("starts a long line shortly before the match", () => {
  const line = "x".repeat(30) + "😀" + "y".repeat(15) + "needle end";
  expect(line.slice(snippetStart(line, line.indexOf("needle")))).toBe("😀" + "y".repeat(15) + "needle end");
  expect(snippetStart("const a = 1;", 6)).toBe(0);
  expect(snippetStart(`${"x".repeat(80)}needle`, 80)).toBe(64);
});

it.each(["/src/a.ts", "src/a.ts"])("starts a glob with a leading slash at the root of %s", (path) => {
  expect(matchesGlobs(path, "/src/*.ts")).toBe(true);
  expect(matchesGlobs(path, "\\src\\*.ts")).toBe(true);
  expect(matchesGlobs(path, "!/src/*.ts")).toBe(false);
  expect(matchesGlobs(path, "/*.ts")).toBe(false);
  expect(matchesGlobs(`lib/${path}`.replace("//", "/"), "/src/*.ts")).toBe(false);
});
