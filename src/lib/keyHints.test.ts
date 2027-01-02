import { afterEach, expect, it } from "vitest";
import { loadKeyHintsEnabled, toggleKeyHints } from "./keyHints";

afterEach(() => localStorage.clear());

it("shows the hints until they are hidden", () => {
  expect(loadKeyHintsEnabled()).toBe(true);
  toggleKeyHints();
  expect(loadKeyHintsEnabled()).toBe(false);
  toggleKeyHints();
  expect(loadKeyHintsEnabled()).toBe(true);
});

it("keeps what the diff review had stored, also after those preferences are saved again", () => {
  localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ keyHints: false }));
  expect(loadKeyHintsEnabled()).toBe(false);
  localStorage.setItem("prDiffReviewPrefs", "{}");
  expect(loadKeyHintsEnabled()).toBe(false);
});
