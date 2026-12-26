import { useRef, useState } from "react";
import {
  applySettingsImport,
  buildSettingsExport,
  parseSettingsImport,
  summarizeSettingsImport,
  type CategoryImportSummary,
  type SettingsCategory,
} from "@/lib/settingsTransfer";
import { SettingsRow } from "./SettingsRow";

const buttonClass =
  "inline-flex h-8 items-center gap-2 rounded-md border border-border px-3 text-xs font-medium hover:bg-secondary";

function downloadJson(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

type ImportPreview = {
  filename: string;
  entries: Record<string, string>;
  skipped: number;
  categories: CategoryImportSummary[];
  selected: ReadonlySet<SettingsCategory>;
};

export function SettingsTransferSettings() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const importButtonRef = useRef<HTMLButtonElement>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [pending, setPending] = useState<{ failed: Record<string, string>; count: number } | null>(null);

  function exportSettings() {
    const doc = buildSettingsExport(window.localStorage);
    const count = Object.keys(doc.entries).length;
    downloadJson(`devdeck-settings-${doc.exportedAt.slice(0, 10)}.json`, JSON.stringify(doc, null, 2));
    setMessage({ text: `Exported ${count} settings. Organizations and credentials are not included.`, error: false });
  }

  function importEntries(entries: Record<string, string>, count: number) {
    const failed = Object.fromEntries(
      Object.entries(entries).filter(([key, value]) => !applySettingsImport({ [key]: value })),
    );
    const keys = Object.keys(failed);
    if (!keys.length) {
      window.location.reload();
      return;
    }
    setPending({ failed, count });
    setMessage({ text: "Saved " + (count - keys.length) + "/" + count + ". Failed: " + keys.join(", "), error: true });
  }

  function cancelPreview() {
    setPreview(null);
    importButtonRef.current?.focus();
  }

  function toggleCategory(category: SettingsCategory) {
    setPreview((current) => {
      if (!current) return null;
      const next = new Set(current.selected);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return { ...current, selected: next };
    });
  }

  function confirmPreview() {
    if (!preview) return;
    const chosen: Record<string, string> = {};
    for (const summary of preview.categories) {
      if (!preview.selected.has(summary.category)) continue;
      for (const key of summary.keys) chosen[key] = preview.entries[key];
    }
    const count = Object.keys(chosen).length;
    if (count === 0) return;
    setPreview(null);
    importEntries(chosen, count);
  }

  async function onFileChosen(file: File | undefined) {
    if (!file) return;
    let text: string;
    try {
      text = await file.text();
    } catch {
      setMessage({ text: "Could not read the settings file.", error: true });
      importButtonRef.current?.focus();
      return;
    }
    const parsed = parseSettingsImport(text);
    if (!parsed.ok) {
      setMessage({ text: parsed.error, error: true });
      importButtonRef.current?.focus();
      return;
    }
    const categories = summarizeSettingsImport(parsed.entries, window.localStorage);
    setPreview({
      filename: file.name,
      entries: parsed.entries,
      skipped: parsed.skipped,
      categories,
      selected: new Set(categories.map((item) => item.category)),
    });
    setMessage(null);
  }

  const selectedCount = preview
    ? preview.categories.reduce(
        (sum, item) => (preview.selected.has(item.category) ? sum + item.keys.length : sum),
        0,
      )
    : 0;

  return (
    <SettingsRow
      title="Export / import settings"
      description={<>Move layouts, saved views, key bindings and color rules to another machine. Organizations and credentials are never included.</>}
    >
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={exportSettings} className={buttonClass}>
            Export settings
          </button>
          <button
            ref={importButtonRef}
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={buttonClass}
          >
            Import settings…
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            aria-label="Settings file to import"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              void onFileChosen(file);
            }}
          />
          {pending && (
            <button type="button" className={buttonClass} onClick={() => importEntries(pending.failed, pending.count)}>
              Retry failed settings
            </button>
          )}
          {message ? (
            <span role="status" className={`text-xs ${message.error ? "text-destructive" : "text-muted-foreground"}`}>
              {message.text}
            </span>
          ) : null}
        </div>
        {preview ? (
          <div
            role="region"
            aria-label="Import preview"
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                cancelPreview();
              }
            }}
            className="space-y-2 rounded-md border border-border bg-muted/40 p-3 text-xs"
          >
            <p className="font-medium">
              Import from &ldquo;{preview.filename}&rdquo;
              {preview.skipped > 0 ? (
                <span className="ml-2 font-normal text-muted-foreground">
                  ({preview.skipped} invalid or unsupported entries skipped)
                </span>
              ) : null}
            </p>
            {preview.categories.length === 0 ? (
              <p className="text-muted-foreground">No valid settings found in this file.</p>
            ) : (
              <ul className="space-y-1">
                {preview.categories.map((summary) => (
                  <li key={summary.category}>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={preview.selected.has(summary.category)}
                        onChange={() => toggleCategory(summary.category)}
                      />
                      <span className="font-medium">{summary.label}</span>
                      <span className="text-muted-foreground">
                        {summary.added} new · {summary.changed} changed · {summary.unchanged} same
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={selectedCount === 0}
                onClick={confirmPreview}
                className="inline-flex h-7 items-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-50"
              >
                Import selected ({selectedCount}) and reload
              </button>
              <button type="button" onClick={cancelPreview} className={buttonClass}>
                Cancel
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </SettingsRow>
  );
}
