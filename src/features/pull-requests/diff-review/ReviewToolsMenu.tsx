import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { MoreHorizontal, Wrench } from "lucide-react";

export type ReviewTool = { label: string; /** Heading it is listed under. */ group?: string; keys: string; count?: number; disabled?: boolean; run: () => void };

/**
 * Tools with their keys, so they can be found without the help page. With
 * `more` it is the ⋯ button at the end of the file header. ↑ / ↓ move, Enter runs, Esc goes back to the diff.
 */
export function ReviewToolsMenu({ tools, more = false, onClosed }: { tools: ReviewTool[]; more?: boolean; onClosed: () => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const items = (root: HTMLDivElement) => [...root.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')];

  useEffect(() => {
    if (!open) return;
    items(rootRef.current!)[0]?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!open) return;
    event.stopPropagation();
    const list = items(event.currentTarget);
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
        aria-label={more ? "More file actions" : undefined}
        title={more ? "More file actions" : undefined}
        onClick={() => setOpen((value) => !value)}
        className={`inline-flex h-7 items-center gap-1.5 rounded-md ${more ? "px-1.5 text-muted-foreground hover:bg-accent hover:text-foreground" : "border border-input bg-field px-2.5 hover:bg-accent"}`}
      >
        {more ? <MoreHorizontal className="h-4 w-4" aria-hidden="true" /> : <><Wrench className="h-3.5 w-3.5" aria-hidden="true" /> Tools</>}
      </button>
      {open ? (
        <div role="menu" aria-label={more ? "File actions" : "Review tools"} className={`z-50 mt-1 rounded-md border border-border bg-card py-1 text-sm shadow-lg ${more ? "absolute right-0 top-full w-60" : "fixed w-72"}`}>
          {tools.map((tool, at) => (
            <Fragment key={tool.label}>
            {tool.group && tool.group !== tools[at - 1]?.group ? (
              <div role="presentation" className={`px-3 pb-0.5 pt-1.5 text-2xs font-semibold text-muted-foreground ${at > 0 ? "mt-1 border-t border-border" : ""}`}>{tool.group}</div>
            ) : null}
            <button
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
              {tool.keys ? <kbd className="rounded-sm border border-border bg-muted px-1 font-mono text-2xs text-muted-foreground">{tool.keys}</kbd> : null}
            </button>
            </Fragment>
          ))}
        </div>
      ) : null}
    </div>
  );
}
