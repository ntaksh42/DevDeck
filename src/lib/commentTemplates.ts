import { readStoredJson, storageKey, writeStoredJson } from "@/lib/storage";

/** Text put into a pull request comment by typing `/name`. */
export type CommentTemplate = { id: string; name: string; text: string };

export const COMMENT_TEMPLATES_STORAGE_KEY = storageKey("azdodeck:commentTemplates", 1);

const DEFAULTS: CommentTemplate[] = [
  { id: "test", name: "test", text: "Could you add a test for this case?" },
  { id: "naming", name: "naming", text: "Could we use a name that says what this is for?" },
  { id: "later", name: "later", text: "This does not have to be part of this pull request. A follow-up is fine." },
];

function isTemplate(value: unknown): value is CommentTemplate {
  const template = value as CommentTemplate | null;
  return typeof template?.id === "string" && typeof template.name === "string" && typeof template.text === "string";
}

/** The saved templates, or the examples until any were saved. */
export function loadCommentTemplates(): CommentTemplate[] {
  return readStoredJson(
    COMMENT_TEMPLATES_STORAGE_KEY,
    (raw) => (Array.isArray(raw) ? raw.filter(isTemplate) : undefined),
    DEFAULTS,
  );
}

export function saveCommentTemplates(templates: CommentTemplate[]): void {
  writeStoredJson(COMMENT_TEMPLATES_STORAGE_KEY, templates);
}

/** A name is typed after `/` up to the next space, so it holds neither. */
export function templateName(typed: string): string {
  return typed.replace(/[\s/／]+/g, "-").replace(/^-/, "");
}

/** The `/name` being typed right before the caret, at the start of a line or after a space. */
export function activeTemplateAt(text: string, caret: number): { start: number; query: string } | null {
  // A Japanese input method types the full-width slash.
  const match = /(?:^|\s)[/／]([^\s/／]*)$/.exec(text.slice(0, caret));
  return match ? { start: caret - match[1].length - 1, query: match[1] } : null;
}

/** Templates to offer for what is typed: names that start with it first, then names that contain it. */
export function matchTemplates(templates: CommentTemplate[], query: string): CommentTemplate[] {
  const typed = query.toLowerCase();
  const usable = templates.filter((template) => template.name && template.text.trim());
  const at = (template: CommentTemplate) => template.name.toLowerCase().indexOf(typed);
  return [...usable.filter((template) => at(template) === 0), ...usable.filter((template) => at(template) > 0)];
}
