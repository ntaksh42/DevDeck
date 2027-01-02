// Export / import of the user's local UI configuration (layouts, saved views,
// key bindings, color rules, ...) as one JSON document so a setup can be moved
// to another machine. Only an allow-list of key prefixes travels, and anything
// that looks like a credential is refused even if it matches the allow-list.
// Organizations and PAT/Azure CLI secrets are never part of the export.

import { LAYOUT_STORAGE_PREFIXES } from "./layoutReset";

export const SETTINGS_EXPORT_VERSION = 1;

const ALLOWED_PREFIXES = [
  ...LAYOUT_STORAGE_PREFIXES,
  "azdodeck:view:",
  "azdodeck:keybindings:",
  "azdodeck:rowColorRules:",
  "azdodeck:commentTemplates:",
  "azdodeck:workItemViews",
  "azdodeck:workItemQueryViews",
  "azdodeck:workItemViewLayout:",
  "azdodeck:workItemTemplates",
  "azdodeck:workItems:fieldPresets",
  "azdodeck:workItems:previewFields",
  "azdodeck:workItems:previewCustomFields",
  "azdodeck:wiPreview:",
  "azdodeck:quickPipelines",
  "azdodeck:pipelineSubscriptions",
  "azdodeck:theme",
  "azdodeck:frameColor",
  "azdodeck:uiFont",
  "azdodeck:uiScale",
  "azdodeck:keyHints",
  "prDiffReviewPrefs",
];

const SECRET_PATTERN = /pat|token|secret|password|credential|azure-cli/i;

export type SettingsCategory =
  | "keybindings"
  | "colorRules"
  | "comments"
  | "workItems"
  | "pipelines"
  | "appearance"
  | "layouts";

export const SETTINGS_CATEGORY_LABELS: Record<SettingsCategory, string> = {
  keybindings: "Key bindings",
  colorRules: "Row color rules",
  comments: "Comment templates",
  workItems: "Work item views & presets",
  pipelines: "Pipelines",
  appearance: "Appearance",
  layouts: "Layouts & saved views",
};

export function settingsCategory(key: string): SettingsCategory {
  if (key.startsWith("azdodeck:keybindings:")) return "keybindings";
  if (key.startsWith("azdodeck:rowColorRules:")) return "colorRules";
  if (key.startsWith("azdodeck:commentTemplates:")) return "comments";
  if (
    key.startsWith("azdodeck:workItem") ||
    key.startsWith("azdodeck:wiPreview:")
  ) {
    return "workItems";
  }
  if (
    key.startsWith("azdodeck:quickPipelines") ||
    key.startsWith("azdodeck:pipelineSubscriptions")
  ) {
    return "pipelines";
  }
  if (
    key.startsWith("azdodeck:theme") ||
    key.startsWith("azdodeck:frameColor") ||
    key.startsWith("azdodeck:uiFont") ||
    key.startsWith("azdodeck:uiScale") ||
    key === "azdodeck:keyHints"
  ) {
    return "appearance";
  }
  return "layouts";
}

const JSON_KEY_PATTERN =
  /(?:keybindings|rowColorRules|commentTemplates|workItemViews|workItemQueryViews|workItemTemplates|fieldPresets|previewFields|previewCustomFields|quickPipelines|pipelineSubscriptions|dockview|prDiffReviewPrefs)/;

/** Rejects corrupt values per setting kind so valid entries survive alongside bad ones. */
export function isValidTransferValue(key: string, value: string): boolean {
  if (key.endsWith(":mode")) return value === "auto" || value === "manual";
  if (key === "azdodeck:theme") {
    return value === "light" || value === "dark" || value === "system";
  }
  if (key === "azdodeck:keyHints") {
    return value === "true" || value === "false";
  }
  if (key === "azdodeck:uiScale") {
    const num = Number(value);
    return Number.isFinite(num) && ((num >= 0.5 && num <= 3) || (num >= 50 && num <= 200));
  }
  if (key.endsWith("Width") || key.endsWith("width")) {
    const num = Number(value);
    return Number.isFinite(num) && num > 0;
  }
  if (JSON_KEY_PATTERN.test(key)) {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed !== null && typeof parsed === "object";
    } catch {
      return false;
    }
  }
  return true;
}

export type CategoryImportSummary = {
  category: SettingsCategory;
  label: string;
  keys: string[];
  added: number;
  changed: number;
  unchanged: number;
};

/** Groups parsed import entries by category and compares them to current storage. */
export function summarizeSettingsImport(
  entries: Record<string, string>,
  storage: Pick<Storage, "getItem">,
): CategoryImportSummary[] {
  const byCategory = new Map<SettingsCategory, CategoryImportSummary>();
  for (const [key, value] of Object.entries(entries)) {
    const category = settingsCategory(key);
    let summary = byCategory.get(category);
    if (!summary) {
      summary = {
        category,
        label: SETTINGS_CATEGORY_LABELS[category],
        keys: [],
        added: 0,
        changed: 0,
        unchanged: 0,
      };
      byCategory.set(category, summary);
    }
    summary.keys.push(key);
    const current = storage.getItem(key);
    if (current === null) summary.added += 1;
    else if (current === value) summary.unchanged += 1;
    else summary.changed += 1;
  }
  return [...byCategory.values()];
}

export type SettingsExport = {
  app: "devdeck";
  version: typeof SETTINGS_EXPORT_VERSION;
  exportedAt: string;
  entries: Record<string, string>;
};

/** True when `key` may be exported / imported. */
export function isTransferableKey(key: string): boolean {
  if (!ALLOWED_PREFIXES.some((prefix) => key.startsWith(prefix))) return false;
  // Match the part after the app prefix so "azdodeck" itself never trips it.
  const suffix = key.startsWith("azdodeck:") ? key.slice("azdodeck:".length) : key;
  return !SECRET_PATTERN.test(suffix);
}

export function buildSettingsExport(
  storage: Pick<Storage, "length" | "key" | "getItem">,
  now: Date = new Date(),
): SettingsExport {
  const entries: Record<string, string> = {};
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (!key || !isTransferableKey(key)) continue;
    const value = storage.getItem(key);
    if (value !== null) entries[key] = value;
  }
  return { app: "devdeck", version: SETTINGS_EXPORT_VERSION, exportedAt: now.toISOString(), entries };
}

export type ParsedSettingsImport =
  | { ok: true; entries: Record<string, string>; skipped: number }
  | { ok: false; error: string };

/** Validates import text. Unknown or unsafe keys are skipped, not applied. */
export function parseSettingsImport(text: string): ParsedSettingsImport {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "The file is not valid JSON." };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "The file is not a DevDeck settings export." };
  }
  const doc = raw as Record<string, unknown>;
  if (doc.app !== "devdeck") {
    return { ok: false, error: "The file is not a DevDeck settings export." };
  }
  if (doc.version !== SETTINGS_EXPORT_VERSION) {
    return { ok: false, error: `Unsupported export version: ${String(doc.version)}.` };
  }
  if (!doc.entries || typeof doc.entries !== "object" || Array.isArray(doc.entries)) {
    return { ok: false, error: "The file has no settings entries." };
  }
  const entries: Record<string, string> = {};
  let skipped = 0;
  for (const [key, value] of Object.entries(doc.entries as Record<string, unknown>)) {
    if (typeof value === "string" && isTransferableKey(key) && isValidTransferValue(key, value)) {
      entries[key] = value;
    } else {
      skipped += 1;
    }
  }
  return { ok: true, entries, skipped };
}

/** Writes imported entries; returns how many were stored. */
export function applySettingsImport(
  entries: Record<string, string>,
  storage: Pick<Storage, "setItem"> = window.localStorage,
): number {
  let stored = 0;
  for (const [key, value] of Object.entries(entries)) {
    if (!isTransferableKey(key)) continue;
    try {
      storage.setItem(key, value);
      stored += 1;
    } catch {
      // Quota or privacy-locked storage: keep going with the remaining keys.
    }
  }
  return stored;
}
