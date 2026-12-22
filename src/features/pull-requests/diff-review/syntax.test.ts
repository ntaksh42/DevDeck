// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildDiffLines, intralineChanges, joinNearby } from "./diffModel";
import { highlightLines } from "./highlight";
import { languageForPath, markRanges } from "./syntax";

describe("syntax", () => {
  it("maps file extensions to languages", () => {
    expect(languageForPath("/src/a.ts")).toBe("typescript");
    expect(languageForPath("/CSharp/Effective.cs")).toBe("csharp");
    expect(languageForPath("/notes.unknownext")).toBeNull();
    expect(languageForPath("/to.constructor")).toBeNull();
    expect(languageForPath("/src/a.ps1")).toBeNull();
    expect(languageForPath("Makefile")).toBe("make");
    expect(languageForPath("app.tsx")).toBe("tsx");
  });

  it("preserves multiline comments, source text and both palettes across cuts", async () => {
    const lines = (await highlightLines("/* a\r\nb */ x < y", "typescript"))!;
    expect(lines[1].map(t => t.text).join("")).toBe("b */ x < y");
    expect(lines[0][0].style).toEqual({ "--diff-light": "#008000", "--diff-dark": "#6A9955" });
    expect(markRanges(lines[1], [[1, 2]])[1].style).toEqual(lines[0][0].style);
  });

  it("distinguishes a method call from a property", async () => {
    const [line] = (await highlightLines("a.value.trim()", "typescript"))!;
    expect(line.find(t => t.text === "trim")?.style).toBeDefined();
    expect(line.find(t => t.text === "value")?.style).not.toEqual(line.find(t => t.text === "trim")?.style);
  });

  it("cuts tokens at changed ranges", () => {
    const pieces = markRanges([{ text: "return a + b;", cls: "" }], [[7, 8]]);
    expect(pieces.map((p) => [p.text, p.changed])).toEqual([
      ["return ", false],
      ["a", true],
      [" + b;", false],
    ]);
  });
});

describe("intralineChanges", () => {
  it("marks only the changed words of a paired line", () => {
    const lines = buildDiffLines("const x = 30000;\n", "const x = options.x ?? 30000;\n");
    const marks = intralineChanges(lines);
    const added = lines.findIndex((line) => line.kind === "add");
    const [from, to] = marks.get(added)![0];
    expect(lines[added].text.slice(from, to)).toContain("options.x");
  });

  it("skips pairs that were rewritten completely", () => {
    const lines = buildDiffLines("alpha beta gamma\n", "totally different words here\n");
    expect(intralineChanges(lines).size).toBe(0);
  });
});

describe("joinNearby", () => {
  it("joins marks two characters apart or closer", () => {
    expect(joinNearby([[0, 1], [3, 4], [10, 12]])).toEqual([[0, 4], [10, 12]]);
  });
});

describe("a very long line", () => {
  it("stays plain without holding up the colors of the other lines", async () => {
    const long = `var a = 1;${"function f(x){return x+1}".repeat(7000)}`;
    const started = performance.now();
    const colored = (await highlightLines(`const b = 2;\n${long}\nconst c = 3;\n`, "javascript"))!;
    expect(performance.now() - started).toBeLessThan(5000);
    expect(colored[1].map((token) => token.text).join("")).toBe(long);
    expect(colored[1]).toHaveLength(1);
    expect(colored[0].length).toBeGreaterThan(1);
    expect(colored[2].length).toBeGreaterThan(1);
  });
});
