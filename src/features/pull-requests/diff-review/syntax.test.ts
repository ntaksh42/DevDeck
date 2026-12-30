// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildDiffLines, intralineChanges } from "./diffModel";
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
    expect(lines[0][0].style).toEqual({ "--diff-light": "#008000", "--diff-dark": "#57a64a" });
    expect(markRanges(lines[1], [[1, 2]])[1].style).toEqual(lines[0][0].style);
  });

  it("colors code as Visual Studio does", async () => {
    const colorOf = async (code: string, language: string, word: string, side: "light" | "dark" = "light") =>
      (await highlightLines(code, language))![0].find((token) => token.text.includes(word))?.style?.[`--diff-${side}`].toLowerCase();
    expect(await colorOf("a.value.trim()", "typescript", "trim")).toBe("#74531f");
    expect(await colorOf("a.value.trim()", "typescript", "value")).toBe("#1f377f");
    expect(await colorOf("const a: Foo = 1;", "typescript", "Foo")).toBe("#2b91af");
    expect(await colorOf("if (x) return 1;", "typescript", "return")).toBe("#8f08c4");
    expect(await colorOf("if (x) return 1;", "csharp", "if", "dark")).toBe("#d8a0df");
    expect(await colorOf("public class Foo : Bar { }", "csharp", "Foo")).toBe("#2b91af");
    expect(await colorOf("public class Foo { }", "csharp", "class")).toBe("#0000ff");
    expect(await colorOf("void Draw(const Scene& s);", "cpp", "Scene")).toBe("#2b91af");
    expect(await colorOf("a.value.trim()", "typescript", "trim", "dark")).toBe("#dcdcaa");
  });

  it("replaces the theme colors that are too faint to read on the diff", async () => {
    const [tag] = (await highlightLines("<a/>", "xml"))![0];
    expect(tag.style?.["--diff-dark"].toLowerCase()).toBe("#9a9a9a");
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

  it("marks a rewritten line across the lines of its block", () => {
    const lines = buildDiffLines("# Introduction\nfirst words\n", "# dnceng\n");
    const texts = [...intralineChanges(lines)].flatMap(([index, ranges]) => ranges.map(([from, to]) => lines[index].text.slice(from, to)));
    expect(texts).toEqual(["Introduction", "first words", "dnceng"]);
  });

  it("counts fewer than three unchanged characters between changes as changed", () => {
    const lines = buildDiffLines("aaaa-xx-bbbb\n", "cccc-xx-dddd\n");
    expect(intralineChanges(lines).get(0)).toEqual([[0, 4], [8, 12]]);
    const close = buildDiffLines("aaaa--bbbb\n", "cccc--dddd\n");
    expect(intralineChanges(close).get(0)).toEqual([[0, 10]]);
  });

  it("leaves a run that only removes to the color of the whole line", () => {
    expect(intralineChanges(buildDiffLines("a\nb\n", "a\n")).size).toBe(0);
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
