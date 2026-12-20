import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Wrench } from "lucide-react";

export type ReviewTool = { label: string; keys: string; count?: number; disabled?: boolean; run: () => void };

/**
 * All review tools with their keys, so they can be found without the help
 * page. ↑ / ↓ move, Enter runs, Esc goes back to the diff.
 */
export function ReviewToolsMenu({ tools, onClosed }: { tools: ReviewTool[]; onClosed: () => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const items = () => [...(rootRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];

  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!open) return;
    event.stopPropagation();
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const target = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[event.key];
    if (target != null) {
      event.preventDefault();
      list[(target + list.length) % list.length]?.focus();
    } else if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      setOpen(false);
      onClosed();
    }
  }

  return (
    <div ref={rootRef} className="relative shrink-0" onKeyDown={onKeyDown}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-7 items-center gap-1.5 rounded-md border border-input bg-field px-2.5 hover:bg-accent"
      >
        <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
        Tools
      </button>
      {open ? (
        <div role="menu" aria-label="Review tools" className="fixed z-50 mt-1 w-72 rounded-md border border-border bg-card py-1 shadow-lg">
          {tools.map((tool) => (
            <button
              key={tool.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={tool.disabled}
              onClick={() => {
                setOpen(false);
                tool.run();
                // A panel or dialog has the focus by now; other tools leave it on the closed menu.
                window.setTimeout(() => {
                  if (!document.activeElement || document.activeElement === document.body) onClosed();
                }, 0);
              }}
              className="flex h-7 w-full items-center gap-2 px-3 text-left hover:bg-accent focus:bg-accent focus:outline-none disabled:opacity-50"
            >
              <span className="min-w-0 flex-1 truncate">{tool.label}</span>
              {tool.count ? <span className="tabular-nums text-muted-foreground">{tool.count}</span> : null}
              <kbd className="rounded-sm border border-border bg-muted px-1 font-mono text-2xs text-muted-foreground">{tool.keys}</kbd>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
