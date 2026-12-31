import { useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, Search, X } from "lucide-react";
import { matchesCombo, resolveKeybindings } from "@/lib/keybindings";
import type { HelpSection } from "@/lib/helpEvents";
import { useFocusTrap } from "@/lib/useFocusTrap";
import { buildHelpGroups } from "./helpSections";

export function HelpDialog({ onClose, section: targetSection, crossOrgSummaryEnabled = false, workItemViewsEnabled = true }: {
  onClose: () => void;
  section?: HelpSection;
  crossOrgSummaryEnabled?: boolean;
  workItemViewsEnabled?: boolean;
}) {
  const filterInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  useFocusTrap(dialogRef);

  useEffect(() => {
    filterInputRef.current?.focus();
    if (targetSection) {
      document
        .querySelector(`[data-help-section="${targetSection}"]`)
        ?.scrollIntoView?.({ block: "start" });
    }
  }, [targetSection]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && event.target instanceof Node && dialogRef.current?.contains(event.target)) {
        event.preventDefault();
        event.stopPropagation();
        if (query.trim()) setQuery("");
        else onClose();
      }
    }
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [onClose, query]);

  const keys = useMemo(resolveKeybindings, []);
  const groups = useMemo(() => {
    const all = buildHelpGroups(keys, crossOrgSummaryEnabled, workItemViewsEnabled);
    const needle = query.trim().toLowerCase();
    if (!needle) return all;
    return all
      .map((group) => {
        if (group.title.toLowerCase().includes(needle)) return group;
        const items = group.items.filter(
          ([label, keys]) =>
            label.toLowerCase().includes(needle) || keys.toLowerCase().includes(needle),
        );
        return items.length > 0 ? { ...group, items } : null;
      })
      .filter((group): group is NonNullable<typeof group> => group !== null);
  }, [query, keys, crossOrgSummaryEnabled, workItemViewsEnabled]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      aria-hidden="false"
    >
      <div
        ref={dialogRef}
        role="dialog"
        onKeyDown={(event) => {
          if (event.defaultPrevented || !matchesCombo(keys.focusFilter, event)) return;
          event.preventDefault();
          event.stopPropagation();
          filterInputRef.current?.focus();
          filterInputRef.current?.select();
        }}
        aria-modal="true"
        aria-labelledby="help-title"
        className="relative flex max-h-[85vh] w-full max-w-4xl flex-col rounded-lg border border-border bg-popover p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-3">
          <h2 id="help-title" className="flex items-center gap-2 text-base font-semibold">
            <Keyboard className="h-4 w-4" aria-hidden="true" />
            Keyboard Shortcuts
          </h2>
          <div className="flex flex-1 items-center justify-end gap-2">
            <div className="flex h-7 w-full max-w-xs items-center gap-1.5 rounded-md border border-input bg-field px-2 focus-within:ring-2 focus-within:ring-ring">
              <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <input
                ref={filterInputRef}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filter shortcuts…"
                aria-label="Filter keyboard shortcuts"
                className="min-w-0 flex-1 bg-transparent text-xs outline-none [&::-webkit-search-cancel-button]:hidden"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear shortcut filter"
                  className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>
            <button
              type="button"
              aria-label="Close keyboard shortcuts"
              className="rounded p-1 text-muted-foreground hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring"
              onClick={onClose}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto pr-1 text-sm" tabIndex={0}>
          {groups.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No shortcuts match “{query}”.
            </p>
          ) : (
            <div className="grid items-start gap-5 md:grid-cols-2">
              {groups.map((group) => {
                const highlighted = group.id !== undefined && group.id === targetSection;
                return (
                  <section
                    key={group.title}
                    className={`rounded-md border p-3 ${
                      highlighted ? "border-primary/40 bg-primary/5" : "border-border/70 bg-card/40"
                    }`}
                  >
                    <p
                      data-help-section={group.id}
                      className={`mb-2 text-xs font-semibold uppercase tracking-wider ${
                        highlighted ? "text-primary" : "text-muted-foreground"
                      }`}
                    >
                      {group.title}
                    </p>
                    <div className="divide-y divide-border/50">
                      {group.items.map(([label, shortcut]) => (
                        <div key={label} className="flex items-center justify-between gap-3 py-1">
                          <span className="min-w-0 text-xs leading-snug text-foreground">{label}</span>
                          <kbd className="shrink-0 whitespace-nowrap rounded bg-muted px-1.5 py-0.5 font-mono text-2xs text-foreground">
                            {shortcut}
                          </kbd>
                        </div>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </div>
        <p className="mt-3 shrink-0 border-t border-border pt-2 text-xs text-muted-foreground">
          {query.trim() ? "Press Esc to clear filter, Esc again to close." : "Scroll for more shortcuts · Press Esc to close."}
        </p>
      </div>
    </div>
  );
}
