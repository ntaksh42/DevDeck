import { beforeEach, expect, it } from "vitest";
import {
  activeTemplateAt,
  COMMENT_TEMPLATES_STORAGE_KEY,
  loadCommentTemplates,
  matchTemplates,
  saveCommentTemplates,
  templateName,
} from "./commentTemplates";
import { buildSettingsExport, isValidTransferValue, settingsCategory } from "./settingsTransfer";

beforeEach(() => window.localStorage.clear());

it("offers the examples until templates were saved, also when all were deleted", () => {
  expect(loadCommentTemplates().map((template) => template.name)).toEqual(["test", "naming", "later"]);
  saveCommentTemplates([]);
  expect(loadCommentTemplates()).toEqual([]);
  window.localStorage.setItem(COMMENT_TEMPLATES_STORAGE_KEY, '[{"id":"a"},{"id":"b","name":"b","text":"B"}]');
  expect(loadCommentTemplates()).toEqual([{ id: "b", name: "b", text: "B" }]);
});

it("reads a name only at the start of a word", () => {
  expect(activeTemplateAt("/te", 3)).toEqual({ start: 0, query: "te" });
  expect(activeTemplateAt("see\n/", 5)).toEqual({ start: 4, query: "" });
  expect(activeTemplateAt("確認 ／te", 6)).toEqual({ start: 3, query: "te" });
  for (const text of ["src/te", "https://", "and / or", "/api/te"]) expect(activeTemplateAt(text, text.length)).toBeNull();
});

it("puts names that start with the typed text first and leaves out unfinished ones", () => {
  const template = (name: string, text = "x") => ({ id: name, name, text });
  const all = [template("later"), template("test"), template("empty", " "), template("")];
  expect(matchTemplates(all, "te").map(({ name }) => name)).toEqual(["test", "later"]);
  expect(matchTemplates(all, "").map(({ name }) => name)).toEqual(["later", "test"]);
  expect(templateName("/add test")).toBe("add-test");
});

it("travels with the exported settings", () => {
  saveCommentTemplates([{ id: "a", name: "a", text: "A" }]);
  expect(buildSettingsExport(window.localStorage).entries).toHaveProperty([COMMENT_TEMPLATES_STORAGE_KEY]);
  expect(settingsCategory(COMMENT_TEMPLATES_STORAGE_KEY)).toBe("comments");
  expect(isValidTransferValue(COMMENT_TEMPLATES_STORAGE_KEY, "nope")).toBe(false);
});
