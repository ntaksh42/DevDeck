import { afterEach, describe, expect, it } from "vitest";
import { loadReviewPrefs } from "./reviewPrefs";

describe("loadReviewPrefs", () => {
  afterEach(() => window.localStorage.clear());

  it("replaces layout values saved under the old defaults, keeping the rest", () => {
    window.localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ split: false, fullFile: false, wrapLines: true, foldComments: true }));
    expect(loadReviewPrefs()).toMatchObject({ split: true, fullFile: true, wrapLines: false, foldComments: true });
  });

  it("keeps a layout chosen since", () => {
    window.localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 2, split: false, fullFile: false, wrapLines: true }));
    expect(loadReviewPrefs()).toMatchObject({ split: false, fullFile: false, wrapLines: false });
    window.localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 3, wrapLines: true }));
    expect(loadReviewPrefs()).toMatchObject({ wrapLines: true });
  });
});
