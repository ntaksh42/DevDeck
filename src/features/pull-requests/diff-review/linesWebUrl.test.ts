import { describe, expect, it } from "vitest";
import { fileWebUrl, linesWebUrl } from "./openPrDiffReview";

const file = fileWebUrl("https://dev.azure.com/org/proj/_git/repo/pullrequest/101", "/src/a.ts")!;

describe("linesWebUrl", () => {
  it("takes whole lines up to the start of the next one", () => {
    expect(linesWebUrl(file, 10, 12)).toBe(
      `${file}&line=10&lineEnd=13&lineStartColumn=1&lineEndColumn=1&lineStyle=plain`,
    );
  });

  it("keeps the columns of a text selection", () => {
    expect(linesWebUrl(file, 10, 10, { startOffset: 3, endOffset: 8 })).toBe(
      `${file}&line=10&lineEnd=10&lineStartColumn=3&lineEndColumn=8&lineStyle=plain`,
    );
  });
});
