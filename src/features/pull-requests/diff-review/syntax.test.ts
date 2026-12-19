import { describe, expect, it } from "vitest";
import { buildDiffLines, intralineChanges, joinNearby } from "./diffModel";
import { highlightLines, tokensByLine } from "./highlight";
import { languageForPath, markRanges } from "./syntax";
import hljs from "highlight.js/lib/common";

describe("syntax", () => {
  it("maps file extensions to languages", () => {
    expect(languageForPath("/src/a.ts")).toBe("typescript");
    expect(languageForPath("/CSharp/Effective.cs")).toBe("csharp");
    expect(languageForPath("/notes.unknownext")).toBeNull();
    expect(languageForPath("/to.constructor")).toBeNull();
    expect(languageForPath("/src/a.ps1")).toBeNull();
    expect(hljs.getLanguage(languageForPath("Makefile")!)).toBeDefined();
  });

  it("keeps a multi-line comment colored on every line and decodes entities", () => {
    const lines = tokensByLine('<span class="hljs-comment">/* a\nb */</span> x &lt; y');
    expect(lines).toEqual([
      [{ text: "/* a", cls: "hljs-comment" }],
      [
        { text: "b */", cls: "hljs-comment" },
        { text: " x < y", cls: "" },
      ],
    ]);
  });

  it("highlights per line so tokens join back to the source line", () => {
    const tokens = highlightLines("const a = 1;\r\nlet b = 'x';\n", "typescript")!;
    expect(tokens[0].map((t) => t.text).join("")).toBe("const a = 1;");
    expect(tokens[1].some((t) => t.cls.includes("hljs-string"))).toBe(true);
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
