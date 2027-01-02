import { useFocusTrap } from "@/lib/useFocusTrap";
import { Search, X } from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Kbd } from "@/components/ShortcutHint";
import { readStoredJson, writeStoredJson } from "@/lib/storage";

export type CommandPaletteAction = {
  disabled?: boolean;
  group: string;
  id: string;
  keywords?: string[];
  label: string;
  run: () => void;
  shortcut?: string;
};

const COMMAND_USAGE_STORAGE_KEY = "azdodeck:commandPalette:usage";

function loadCommandUsage(): Record<string, number> {
  return readStoredJson(
    COMMAND_USAGE_STORAGE_KEY,
    (raw) => (raw && typeof raw === "object" ? (raw as Record<string, number>) : undefined),
    {},
  );
}

function recordCommandUsage(id: string) {
  const usage = loadCommandUsage();
  usage[id] = Date.now();
  writeStoredJson(COMMAND_USAGE_STORAGE_KEY, usage);
}

export function CommandPalette({
  actions,
  onClose,
  scope,
}: {
  actions: CommandPaletteAction[];
  onClose: () => void;
  /** The screen the first commands act on. */
  scope?: string;
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [usage] = useState<Record<string, number>>(() => loadCommandUsage());
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const rows = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const matched = actions.filter((action) => {
      if (action.disabled) return false;
      const haystack = [action.group, action.label, action.shortcut, ...(action.keywords ?? [])]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
    const groups = [...new Set(matched.map((action) => action.group))];
    return matched
      .map((action, index) => ({ action, index }))
      .sort((left, right) =>
        groups.indexOf(left.action.group) - groups.indexOf(right.action.group) ||
        (usage[right.action.id] ?? 0) - (usage[left.action.id] ?? 0) ||
        left.index - right.index)
      .map((entry) => entry.action);
  }, [actions, query, usage]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    setActiveIndex((index) => Math.min(index, Math.max(rows.length - 1, 0)));
  }, [rows.length]);

  useEffect(() => {
    rowRefs.current[activeIndex]?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, rows.length]);

  function run(index: number) {
    const action = rows[index];
    if (!action) return;
    recordCommandUsage(action.id);
    onClose();
    window.setTimeout(action.run, 0);
  }

  function moveActiveRow(delta: number) {
    const next = Math.max(0, Math.min(activeIndex + delta, rows.length - 1));
    setActiveIndex(next);
    if (rowRefs.current.some((row) => row === document.activeElement)) {
      rowRefs.current[next]?.focus();
    }
  }

  function handleDialogKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    // Enter/Escape/arrows during IME composition drive the IME, not the palette.
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      moveActiveRow(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveActiveRow(-1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(activeIndex);
    }
  }

  return (
    <div
      aria-hidden="false"
      className="fixed inset-0 z-[110] flex items-start justify-center bg-black/35 px-3 pb-4 pt-[min(12vh,4rem)]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="flex max-h-full w-full max-w-[48rem] flex-col overflow-hidden rounded-lg border border-border bg-popover shadow-xl"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleDialogKeyDown}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          {scope ? (
            <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-2xs font-semibold text-link">{scope}</span>
          ) : null}
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-listbox"
            aria-activedescendant={rows[activeIndex] ? `command-palette-opt-${activeIndex}` : undefined}
            aria-autocomplete="list"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Type a command…"
            className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
          <button
            type="button"
            aria-label="Close command palette"
            onKeyDown={(event) => { if (event.key === "Enter") event.stopPropagation(); }}
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div id="command-palette-listbox" role="listbox" aria-label="Command palette results" className="min-h-0 max-h-[50vh] shrink overflow-auto p-1">
          {rows.length === 0 ? (
            <div className="px-3 py-8 text-center text-sm text-muted-foreground">No matching commands.</div>
          ) : null}
          {rows.map((row, index) => (
            <div key={row.id}>
              {rows[index - 1]?.group !== row.group ? (
                <div className="px-2 pb-1 pt-2 text-2xs font-semibold text-muted-foreground">{row.group}</div>
              ) : null}
              <button
                id={`command-palette-opt-${index}`}
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                ref={(element) => {
                  rowRefs.current[index] = element;
                }}
                aria-current={index === activeIndex ? "true" : undefined}
                // Not mouseenter: the browser also fires that when rows appear
                // or scroll under a resting pointer, which stole the active
                // row from the arrow keys and from the top match.
                onMouseMove={() => setActiveIndex(index)}
                onFocus={() => setActiveIndex(index)}
                onClick={() => run(index)}
                className={`relative flex w-full items-center justify-between gap-3 rounded-md py-1.5 pl-3 pr-2 text-left text-sm outline-none transition-colors ${
                  index === activeIndex
                    ? "bg-primary/10 text-foreground ring-2 ring-inset ring-primary/70 shadow-sm"
                    : "text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                }`}
              >
                {index === activeIndex ? (
                  <span className="absolute inset-y-1 left-1 w-1 rounded-full bg-primary" aria-hidden="true" />
                ) : null}
                <span className="min-w-0 truncate">{row.label}</span>
                {row.shortcut ? (
                  <kbd className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
                    {row.shortcut}
                  </kbd>
                ) : null}
              </button>
            </div>
          ))}
        </div>
        <div className="flex shrink-0 gap-3 border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
          <span><Kbd>↑</Kbd> <Kbd>↓</Kbd> Select</span>
          <span><Kbd>Enter</Kbd> Run</span>
          <span><Kbd>Esc</Kbd> Close</span>
        </div>
      </div>
    </div>
  );
}
