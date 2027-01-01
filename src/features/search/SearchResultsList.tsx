import { useEffect, useLayoutEffect, useRef } from "react";
import { BookOpen, Code2, GitPullRequest, ListChecks, Loader2 } from "lucide-react";
import { useLatestRef } from "@/lib/useLatestRef";
import { formatDate } from "@/lib/utils";
import type { SearchResultItem } from "./searchTypes";

function KindIcon({ kind }: { kind: SearchResultItem["kind"] }) {
  if (kind === "pullRequests") return <GitPullRequest className="h-3.5 w-3.5 shrink-0 text-info" aria-hidden="true" />;
  if (kind === "workItems") return <ListChecks className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />;
  if (kind === "wiki") return <BookOpen className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />;
  return <Code2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
}

export function SearchResultsList({
  items,
  searchKey,
  selectedKey,
  onSelect,
  onOpen,
  onOpenExternal,
  onCopyUrl,
  isFetching,
  hasSearched,
  warnings,
  error,
  onRetry,
  focusListRef,
  onReturnToInput,
}: {
  items: SearchResultItem[];
  /** Identifies the search and tab shown; the list starts at the top when it changes. */
  searchKey: string;
  selectedKey: string | null;
  onSelect: (key: string) => void;
  onOpen: (item: SearchResultItem) => void;
  onOpenExternal: (item: SearchResultItem) => void;
  onCopyUrl: (item: SearchResultItem) => void;
  isFetching: boolean;
  hasSearched: boolean;
  warnings: string[];
  error: string | null;
  onRetry: () => void;
  focusListRef: React.MutableRefObject<(() => void) | null>;
  onReturnToInput: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const selectedIndex = Math.max(0, items.findIndex((item) => item.key === selectedKey));

  // Not when `selectedKey` changes: slower results are listed above the cached
  // ones, and a new first result must not pull a reader back to the top.
  const latestSelectedKey = useLatestRef(selectedKey);
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    // A result picked in the tab before can still be selected further down.
    const selected = latestSelectedKey.current;
    if (selected) rowRefs.current.get(selected)?.scrollIntoView?.({ block: "nearest" });
  }, [searchKey, latestSelectedKey]);

  useEffect(() => {
    focusListRef.current = () => {
      const targetKey = selectedKey ?? items[0]?.key;
      if (targetKey) rowRefs.current.get(targetKey)?.focus();
    };
    return () => {
      focusListRef.current = null;
    };
  }, [focusListRef, items, selectedKey]);

  function moveSelection(index: number) {
    const clamped = Math.max(0, Math.min(items.length - 1, index));
    const target = items[clamped];
    if (!target) return;
    onSelect(target.key);
    rowRefs.current.get(target.key)?.focus();
  }

  function onRowKeyDown(event: React.KeyboardEvent, item: SearchResultItem, index: number) {
    const letter = event.ctrlKey || event.metaKey || event.altKey ? "" : event.key.toLowerCase();
    if (event.key === "ArrowDown" || letter === "j") {
      event.preventDefault();
      moveSelection(index + 1);
      return;
    }
    if (event.key === "ArrowUp" || letter === "k") {
      event.preventDefault();
      if (index === 0) onReturnToInput();
      else moveSelection(index - 1);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      moveSelection(0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      moveSelection(items.length - 1);
      return;
    }
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      onOpenExternal(item);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      onOpen(item);
      return;
    }
    if ((event.key === "o" || event.key === "O") && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      onOpenExternal(item);
      return;
    }
    if ((event.key === "c" || event.key === "C") && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      onCopyUrl(item);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      onReturnToInput();
    }
  }

  return (
    <div
      ref={scrollRef}
      data-primary-grid="true"
      className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-lg border border-border bg-card shadow-[0_1px_3px_hsl(220_30%_20%/0.10),0_4px_12px_hsl(220_30%_20%/0.06)]"
      aria-label="Search results"
    >
      {warnings.length > 0 ? (
        <div role="status" className="border-b border-warning/40 bg-warning/10 px-3 py-1.5 text-xs text-foreground">
          {warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="flex items-center justify-between gap-2 border-b border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <span>{error}</span>
          <button
            type="button"
            onClick={onRetry}
            className="shrink-0 rounded border border-destructive/40 px-2 py-0.5 font-medium hover:bg-destructive/10 focus:outline-none focus:ring-2 focus:ring-ring"
          >
            Retry
          </button>
        </div>
      ) : null}

      {isFetching && items.length === 0 ? (
        <div className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Searching…
        </div>
      ) : !hasSearched ? (
        <div className="px-4 py-8 text-sm text-muted-foreground">
          Enter at least 2 characters, an item ID, or paste an Azure DevOps URL.
        </div>
      ) : items.length === 0 && !error ? (
        <div className="px-4 py-8 text-sm text-muted-foreground">
          No matching items found.
        </div>
      ) : (
        <div role="listbox" aria-label="Search result rows" className="divide-y divide-border">
          {items.map((item, index) => {
            const selected = item.key === (selectedKey ?? items[selectedIndex]?.key);
            return (
              <button
                key={item.key}
                ref={(node) => {
                  if (node) rowRefs.current.set(item.key, node);
                  else rowRefs.current.delete(item.key);
                }}
                type="button"
                role="option"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => onSelect(item.key)}
                onDoubleClick={() => onOpen(item)}
                onKeyDown={(event) => onRowKeyDown(event, item, index)}
                className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm outline-none focus:ring-2 focus:ring-inset focus:ring-ring ${
                  selected
                    ? "border-l-2 border-l-primary bg-primary/10"
                    : "border-l-2 border-l-transparent hover:bg-muted/50"
                }`}
              >
                <KindIcon kind={item.kind} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{item.title}</div>
                  <div className="truncate text-xs text-muted-foreground">{item.subtitle}</div>
                </div>
                {"cached" in item && item.cached ? (
                  <span className="shrink-0 rounded border border-border/70 bg-muted/60 px-1 py-0.5 text-3xs text-muted-foreground">
                    Cached
                  </span>
                ) : null}
                <span className="shrink-0 rounded border border-border bg-card px-1.5 py-0.5 text-3xs text-muted-foreground">
                  {item.badge}
                </span>
                {item.date ? (
                  <span className="hidden shrink-0 text-3xs tabular-nums text-muted-foreground sm:inline">
                    {formatDate(item.date)}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
