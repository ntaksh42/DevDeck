import { Loader2, Search, X } from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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

export type CommandPaletteSearchItem = {
  detail?: string;
  group: string;
  id: string;
  label: string;
  run: () => void;
  runAlt?: () => void;
};

export type CommandPaletteSearch = {
  items: CommandPaletteSearchItem[];
  onQueryChange: (query: string) => void;
  pending: boolean;
  status?: string;
  error?: string;
};

type PaletteRow = {
  detail?: string;
  group: string;
  id: string;
  label: string;
  onRun: () => void;
  onRunAlt?: () => void;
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
  search,
}: {
  actions: CommandPaletteAction[];
  onClose: () => void;
  search?: CommandPaletteSearch;
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  // The row picked with the arrow keys. Search results arrive after the
  // actions and are listed above them, so an index alone would point at a
  // different row once they land; the picked row is followed by its id.
  const pickedRowIdRef = useRef<string | null>(null);
  const [usage, setUsage] = useState<Record<string, number>>(() => loadCommandUsage());
  const inputRef = useRef<HTMLInputElement | null>(null);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const filteredActions = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matched = actions.filter((action) => {
      if (action.disabled) return false;
      if (terms.length === 0) return true;
      const haystack = [
        action.group,
        action.label,
        action.shortcut,
        ...(action.keywords ?? []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
    const groupOrder = new Map<string, number>();
    for (const action of matched) {
      if (!groupOrder.has(action.group)) {
        groupOrder.set(action.group, groupOrder.size);
      }
    }
    return matched
      .map((action, index) => ({ action, index }))
      .sort((left, right) => {
        const groupDelta =
          (groupOrder.get(left.action.group) ?? 0) - (groupOrder.get(right.action.group) ?? 0);
        if (groupDelta !== 0) return groupDelta;
        const usageDelta = (usage[right.action.id] ?? 0) - (usage[left.action.id] ?? 0);
        if (usageDelta !== 0) return usageDelta;
        return left.index - right.index;
      })
      .map((entry) => entry.action);
  }, [actions, query, usage]);

  const rows = useMemo<PaletteRow[]>(() => {
    const actionRows: PaletteRow[] = filteredActions.map((action) => ({
      group: action.group,
      id: `action:${action.id}`,
      label: action.label,
      shortcut: action.shortcut,
      onRun: () => {
        recordCommandUsage(action.id);
        setUsage(loadCommandUsage());
        onClose();
        window.setTimeout(action.run, 0);
      },
    }));
    const searchRows: PaletteRow[] = (search?.items ?? []).map((item) => {
      const runAlt = item.runAlt;
      return {
        detail: item.detail,
        group: item.group,
        id: `search:${item.id}`,
        label: item.label,
        onRun: () => {
          onClose();
          window.setTimeout(item.run, 0);
        },
        onRunAlt: runAlt
          ? () => {
              onClose();
              window.setTimeout(runAlt, 0);
            }
          : undefined,
      };
    });
    return [...searchRows, ...actionRows];
  }, [filteredActions, onClose, search?.items]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    pickedRowIdRef.current = null;
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const focusedIndex = rowRefs.current.findIndex((row) => row === document.activeElement);
    const picked = pickedRowIdRef.current;
    const pickedIndex = picked ? rows.findIndex((row) => row.id === picked) : -1;
    setActiveIndex((index) =>
      focusedIndex >= 0
        ? focusedIndex
        : pickedIndex >= 0
          ? pickedIndex
          : Math.min(index, Math.max(rows.length - 1, 0)),
    );
  }, [rows]);

  useEffect(() => {
    rowRefs.current[activeIndex]?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, rows.length]);

  function runActiveRow(index = activeIndex, alt = false) {
    const row = rows[index];
    if (!row) return;
    if (alt) {
      row.onRunAlt?.();
      return;
    }
    row.onRun();
  }

  function moveActiveRow(delta: number) {
    const next = Math.max(0, Math.min(activeIndex + delta, rows.length - 1));
    pickedRowIdRef.current = rows[next]?.id ?? null;
    setActiveIndex(next);
    if (rowRefs.current.some((row) => row === document.activeElement)) {
      rowRefs.current[next]?.focus();
    }
  }

  function handleDialogKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    // Enter/Escape/arrows during IME composition drive the IME, not the palette.
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Tab") {
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("input, button"));
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveActiveRow(1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      moveActiveRow(-1);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      runActiveRow(activeIndex, event.ctrlKey || event.metaKey);
    }
  }

  return (
    <div
      aria-hidden="false"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 px-3 pt-[12vh] backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="w-full max-w-xl overflow-hidden rounded-lg border border-border bg-popover shadow-xl"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleDialogKeyDown}
      >
        <div className="flex items-center gap-2 border-b border-border px-3 py-2">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-listbox"
            aria-activedescendant={rows[activeIndex] ? `command-palette-opt-${activeIndex}` : undefined}
            aria-autocomplete="list"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              search?.onQueryChange(event.target.value);
            }}
            placeholder={search ? "Type a command or search…" : "Type a command…"}
            className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
          {search?.pending ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
          ) : null}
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
        {search?.status && <p role="status" className="border-b border-border px-3 py-2 text-xs text-muted-foreground">{search.status}</p>}
        {search?.error && <p role="alert" className="border-b border-border px-3 py-2 text-xs text-destructive">{search.error}</p>}
        <div id="command-palette-listbox" role="listbox" aria-label="Command palette results" className="max-h-[50vh] overflow-auto p-1">
          {rows.length === 0 ? (
            <div className="px-3 py-8 text-center text-sm text-muted-foreground">
              {search?.pending ? "Searching…" : "No matching items or commands. Try an exact ID or title (2+ characters)."}
            </div>
          ) : (
            rows.map((row, index) => {
              const previous = rows[index - 1];
              const showGroup = !previous || previous.group !== row.group;
              return (
                <div key={row.id}>
                  {showGroup ? (
                    <div className="px-2 pb-1 pt-2 text-2xs font-semibold uppercase text-muted-foreground">
                      {row.group}
                    </div>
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
                    onClick={() => runActiveRow(index)}
                    className={`relative flex w-full items-center justify-between gap-3 rounded-md py-1.5 pl-3 pr-2 text-left text-sm outline-none transition-colors ${
                      index === activeIndex
                        ? "bg-primary/10 text-foreground ring-2 ring-inset ring-primary/70 shadow-sm"
                        : "text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    }`}
                  >
                    {index === activeIndex ? (
                      <span
                        className="absolute inset-y-1 left-1 w-1 rounded-full bg-primary"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="min-w-0 truncate">
                      {row.label}
                      {row.detail ? (
                        <span className="ml-2 text-xs text-muted-foreground">{row.detail}</span>
                      ) : null}
                    </span>
                    {row.shortcut ? (
                      <kbd className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
                        {row.shortcut}
                      </kbd>
                    ) : null}
                  </button>
                </div>
              );
            })
          )}
        </div>
        {search ? (
          <div className="border-t border-border px-3 py-1.5 text-2xs text-muted-foreground">
            Search exact IDs or title text. Filter with{" "}
            <kbd className="rounded bg-muted px-1 font-mono">wi:</kbd>{" "}
            <kbd className="rounded bg-muted px-1 font-mono">pr:</kbd>{" "}
            <kbd className="rounded bg-muted px-1 font-mono">wiki:</kbd>{" "}
            <kbd className="rounded bg-muted px-1 font-mono">inbox:</kbd> · paste an Azure DevOps
            link to open it · open in browser with{" "}
            <kbd className="rounded bg-muted px-1 font-mono">Ctrl+Enter</kbd>
          </div>
        ) : null}
      </div>
    </div>
  );
}
