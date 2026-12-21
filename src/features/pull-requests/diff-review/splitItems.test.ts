import { describe, expect, it } from "vitest";
import { codeBreaks, firstWordLength } from "./codeBreaks";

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
