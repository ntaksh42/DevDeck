import { describe, expect, it } from "vitest";
import { codeBreaks, firstWordLength } from "./codeBreaks";
import type { ElsewhereLine } from "./crossFile";
import type { DiffLine } from "./diffModel";
import { describeRun } from "./splitItems";

const del = (text: string, baseLine: number) => ({ kind: "del", text, baseLine, targetLine: null }) as DiffLine;
const add = (text: string, targetLine: number) => ({ kind: "add", text, baseLine: null, targetLine }) as DiffLine;
const to = (path: string, index: number): ElsewhereLine => ({ title: "", to: { path, index } });
const none = new Map<number, number>();

describe("describeRun", () => {
  const lines = [del("", 1), del("a", 2), del("b", 3), add("a", 9)];

  it("counts plain lines as added or removed", () => {
    expect(describeRun([0], "del", { lines, moves: none })).toEqual({ text: "← 1 line removed" });
    expect(describeRun([0, 1], "add", { lines, moves: none })).toEqual({ text: "2 lines added →" });
  });

  it("counts lines moved to another file apart and points at the first one", () => {
    const elsewhere = new Map([[1, to("/src/money.ts", 4)], [2, to("/src/money.ts", 5)]]);
    expect(describeRun([0, 1, 2], "del", { lines, moves: none, elsewhere })).toEqual({
      text: "← 2 lines moved to money.ts · 1 removed",
      moved: { path: "/src/money.ts", index: 4, side: "right" },
    });
    expect(describeRun([1, 2], "add", { lines, moves: none, elsewhere }).text).toBe("2 lines moved from money.ts →");
  });

  it("names several destinations by their number", () => {
    const elsewhere = new Map([[1, to("/a.ts", 4)], [2, to("/b.ts", 5)]]);
    expect(describeRun([1, 2], "del", { lines, moves: none, elsewhere }).text).toBe("← 2 lines moved to 2 places");
  });

  it("finds the other side of a move within the file", () => {
    expect(describeRun([1], "del", { lines, moves: new Map([[1, 9]]) })).toEqual({
      text: "← 1 line moved elsewhere in this file",
      moved: { path: null, index: 3, side: "right" },
    });
  });
});

describe("codeBreaks", () => {
  it("breaks after opening brackets, dots and commas, never inside a name or a number", () => {
    const text = "const label1 = formatTitle(items[0].title,next(1.25));";
    const cut = codeBreaks(text).map((at) => text.slice(at).split(/\W/)[0]);
    expect(cut).toEqual(["items", "title", "next"]);
  });

  it("leaves lines without long runs alone", () => {
    expect(codeBreaks("a.b(c, d)")).toEqual([]);
  });
});

it("keeps a short first word whole", () => {
  expect(firstWordLength("const a = 1")).toBe(5);
  expect(firstWordLength("a".repeat(30))).toBe(1);
  expect(firstWordLength("{ id }")).toBe(1);
});
