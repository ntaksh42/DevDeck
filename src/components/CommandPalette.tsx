import { useFocusTrap } from "@/lib/useFocusTrap";
import { Loader2, Search, X } from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { PaletteFooter, PaletteItemColumns, PaletteSearchTips } from "./CommandPaletteRow";
import { readStoredJson, writeStoredJson } from "@/lib/storage";

export type CommandPaletteAction = {
  detail?: string;
  disabled?: boolean;
  group: string;
  id: string;
  keywords?: string[];
  label: string;
  run: () => void;
  shortcut?: string;
  /** Left out of the list shown before anything is typed. */
  typedOnly?: boolean;
};

/** The parts of a work item or pull request row, shown in columns. */
export type CommandPaletteItem = {
  kind: "workItems" | "pullRequests";
  number: string;
  title: string;
  state: string;
  workItemType: string;
};

export type CommandPaletteSearchItem = {
  detail?: string;
  group: string;
  id: string;
  item?: CommandPaletteItem;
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
  /** Always the last row. */
  fallback?: CommandPaletteSearchItem;
};

type PaletteRow = {
  detail?: string;
  group: string;
  id: string;
  item?: CommandPaletteItem;
  label: string;
  onRun: () => void;
  onRunAlt?: () => void;
  shortcut?: string;
};

/** Items come first and need no heading. */
const UNTITLED_GROUP = "Items";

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
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const [tipsOpen, setTipsOpen] = useState(false);
  const commandsOnly = query.trimStart().startsWith(">");
  const terms = useMemo(
    () => query.trim().replace(/^>|^(?:wi|pr):/i, "").toLowerCase().split(/\s+/).filter(Boolean),
    [query],
  );

  // With an item-only prefix, Enter must not run a command instead.
  const itemsOnly = /^\s*(?:wi|pr|unsent):/i.test(query);

  const filteredActions = useMemo(() => {
    if (itemsOnly) return [];
    const matched = actions.filter((action) => {
      if (action.disabled) return false;
      // Before anything is typed, a palette with items lists only where to go.
      if (terms.length === 0) return commandsOnly || !search || !action.typedOnly;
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
  }, [actions, terms, itemsOnly, commandsOnly, !search, usage]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo<PaletteRow[]>(() => {
    const actionRows: PaletteRow[] = filteredActions.map((action) => ({
      detail: action.detail,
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
    const toRow = (item: CommandPaletteSearchItem): PaletteRow => {
      const runAlt = item.runAlt;
      return {
        detail: item.detail,
        group: item.group,
        id: `search:${item.id}`,
        item: item.item,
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
    };
    return [
      ...(search?.items ?? []).map(toRow),
      ...actionRows,
      ...(search?.fallback ? [toRow(search.fallback)] : []),
    ];
  }, [filteredActions, onClose, search?.items, search?.fallback]);
  const onlyFallback = rows.length === (search?.fallback ? 1 : 0);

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
    if (event.key === "Escape") {
      event.preventDefault();
      if (tipsOpen) setTipsOpen(false);
      else onClose();
      return;
    }
    if (event.key === "?" && query === "" && search && event.target === inputRef.current) {
      event.preventDefault();
      setTipsOpen((open) => !open);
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
            placeholder={search ? "Search work items, PRs, views…" : "Type a command…"}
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
        {search?.status && <p role="status" className="shrink-0 border-b border-border px-3 py-2 text-xs text-muted-foreground">{search.status}</p>}
        {search?.error && <p role="alert" className="shrink-0 border-b border-border px-3 py-2 text-xs text-destructive">{search.error}</p>}
        <div id="command-palette-listbox" role="listbox" aria-label="Command palette results" className="min-h-0 max-h-[50vh] shrink overflow-auto p-1">
          {onlyFallback ? (
            <div className="px-3 py-8 text-center text-sm text-muted-foreground">
              {search?.pending ? "Searching…" : "No matching items or commands."}
            </div>
          ) : null}
            {rows.map((row, index) => {
              const previous = rows[index - 1];
              const showGroup = !previous || previous.group !== row.group;
              return (
                <div key={row.id}>
                  {showGroup && previous && !row.group ? <div className="my-1 border-t border-border" /> : null}
                  {showGroup && row.group && row.group !== UNTITLED_GROUP ? (
                    <div className="px-2 pb-1 pt-2 text-2xs font-semibold text-muted-foreground">
                      {row.group}
                    </div>
                  ) : null}
                  <button
                    id={`command-palette-opt-${index}`}
                    type="button"
                    role="option"
                    aria-label={row.item
                      ? [row.label, row.item.workItemType, row.detail, row.item.state].filter(Boolean).join(" ")
                      : undefined}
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
                    {row.item ? (
                      <PaletteItemColumns item={row.item} detail={row.detail} terms={terms} />
                    ) : (
                      <span className="min-w-0 truncate">
                        {row.label}
                        {row.detail ? (
                          <span className="ml-2 text-xs text-muted-foreground">{row.detail}</span>
                        ) : null}
                      </span>
                    )}
                    {row.shortcut ? (
                      <kbd className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
                        {row.shortcut}
                      </kbd>
                    ) : null}
                  </button>
                </div>
              );
            })}
        </div>
        {search && tipsOpen ? <PaletteSearchTips /> : null}
        {search ? (
          <PaletteFooter tipsOpen={tipsOpen} onToggleTips={() => setTipsOpen((open) => !open)} />
        ) : null}
      </div>
    </div>
  );
}
