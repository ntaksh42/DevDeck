import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { isImeComposing, isEditableTarget } from "@/lib/utils";

/**
 * The list panels at the right of the review (my comments, repeated changes, …):
 * rows on top, details of the selected one below. ↑ / ↓ select, Enter goes to
 * the row's place in the diff, Esc closes; the diff's own keys stay out.
 */
export function ReviewSidePanel<T>({
  title,
  items,
  keyOf,
  renderRow,
  renderDetail,
  onOpen,
  onClose,
  onKey,
  initialKey,
  emptyText,
  status,
  actions,
  hint = "↑ ↓ select · Enter go to line · Esc close",
}: {
  title: string;
  items: T[];
  keyOf: (item: T) => string;
  renderRow: (item: T) => ReactNode;
  renderDetail?: (item: T) => ReactNode;
  onOpen: (item: T) => void;
  onClose: () => void;
  /** Extra keys for the selected row; true when handled. */
  onKey?: (key: string, item: T) => boolean;
  initialKey?: string;
  emptyText: string;
  status?: ReactNode;
  actions?: ReactNode;
  hint?: string;
}) {
  const [selectedKey, setSelectedKey] = useState(initialKey ?? "");
  const panelRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // A removed row hands the selection to the one that takes its place.
  const lastIndex = useRef(0);
  const found = items.findIndex((item) => keyOf(item) === selectedKey);
  const index = found >= 0 ? found : Math.min(lastIndex.current, Math.max(0, items.length - 1));
  lastIndex.current = index;
  const selected = items[index];

  useEffect(() => panelRef.current?.focus(), []);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [index, items.length]);

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    // Shortcuts with Ctrl (go to file, search, …) work from here as well.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    event.stopPropagation();
    if (isImeComposing(event)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (!selected || isEditableTarget(event.target)) return;
    const onControl = event.target instanceof HTMLElement && event.target !== panelRef.current && !!event.target.closest("button,a,input,summary");
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const next = (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      setSelectedKey(keyOf(items[next]));
      panelRef.current?.focus();
    } else if (event.key === "Enter" && !onControl) onOpen(selected);
    else if (onControl && event.key === " ") return;
    else if (!onKey?.(event.key.toLowerCase(), selected)) return;
    event.preventDefault();
  }

  return (
    <aside
      ref={panelRef}
      aria-label={title}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="ml-2 flex w-[clamp(20rem,34%,40rem)] shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-card text-xs shadow-pane outline-none focus-visible:ring-1 focus-visible:ring-ring"
    >
      <div className="flex items-center gap-2 border-b border-border bg-muted/50 px-2.5 py-2">
        <strong className="truncate text-sm font-semibold">{title}</strong>
        <span className="tabular-nums text-muted-foreground">{items.length}</span>
        <span className="flex-1" />
        {actions}
        <button type="button" onClick={onClose} aria-label={`Close ${title}`} title="Close (Esc)" className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
      {items.length === 0 ? <p className="p-3 text-muted-foreground">{emptyText}</p> : null}
      <div ref={listRef} role="listbox" aria-label={title} className={renderDetail ? "max-h-[42%] shrink-0 overflow-auto" : "min-h-0 flex-1 overflow-auto"}>
        {items.map((item, at) => (
          <div
            key={keyOf(item)}
            role="option"
            aria-selected={at === index}
            onClick={() => {
              setSelectedKey(keyOf(item));
              panelRef.current?.focus();
            }}
            onDoubleClick={() => onOpen(item)}
            className="cursor-pointer border-b border-border/60 px-2.5 py-1.5 hover:bg-accent aria-selected:bg-primary/15 aria-selected:shadow-[inset_3px_0_0_hsl(var(--primary))]"
          >
            {renderRow(item)}
          </div>
        ))}
      </div>
      {status ? <p role="status" className="border-t border-border px-2.5 py-1.5 text-muted-foreground">{status}</p> : null}
      {renderDetail && selected ? (
        <div key={keyOf(selected)} className="min-h-0 flex-1 overflow-auto border-t border-border">{renderDetail(selected)}</div>
      ) : null}
      <p className="mt-auto border-t border-border bg-muted/40 px-2.5 py-1.5 text-2xs text-muted-foreground">{hint}</p>
    </aside>
  );
}

/** A file name with its line, the folder kept in the tooltip. */
export function PlaceLabel({ path, line }: { path: string; line?: number | null }) {
  return (
    <span className="min-w-0 truncate font-code" title={path}>
      {path.slice(path.lastIndexOf("/") + 1)}
      {line != null ? `:${line}` : ""}
    </span>
  );
}
