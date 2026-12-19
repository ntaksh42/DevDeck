import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { PrChangedFile } from "@/lib/azdoCommands";
import { changeLetter } from "./fileTree";
import { quickOpenMatches } from "./fileFilter";

/**
 * Ctrl+P: type part of a file's name, ↑ / ↓ to pick, Enter to open it,
 * Escape to cancel. Keys stay inside this box; the review gets focus back.
 */
export function PrDiffQuickOpen({
  files,
  onPick,
  onClose,
}: {
  files: PrChangedFile[];
  onPick: (file: PrChangedFile) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const matches = useMemo(() => quickOpenMatches(files, query), [files, query]);

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(matches.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const file = matches[active];
      if (file) onPick(file);
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "p") {
      event.preventDefault();
    }
  }

  return (
    <div className="absolute inset-0 z-50 flex justify-center bg-black/30 pt-24" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-label="Go to file"
        onKeyDown={onKeyDown}
        onMouseDown={(event) => event.stopPropagation()}
        className="flex h-fit max-h-[60vh] w-[36rem] flex-col overflow-hidden rounded-lg border border-border bg-card shadow-pane"
      >
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="pr-diff-quick-open-list"
          aria-activedescendant={matches[active] ? `pr-diff-quick-open-${active}` : undefined}
          aria-label="File name"
          placeholder="Go to file…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="h-10 border-b border-border bg-transparent px-3 text-sm outline-none"
        />
        <ul ref={listRef} id="pr-diff-quick-open-list" role="listbox" aria-label="Matching files" className="min-h-0 overflow-auto py-1 text-sm">
          {matches.length === 0 ? <li className="px-3 py-2 text-muted-foreground">No matching files.</li> : null}
          {matches.map((file, index) => {
            const name = file.path.slice(file.path.lastIndexOf("/") + 1);
            return (
              <li
                key={file.path}
                id={`pr-diff-quick-open-${index}`}
                data-index={index}
                role="option"
                aria-selected={index === active}
                onMouseEnter={() => setActive(index)}
                onClick={() => onPick(file)}
                className={`flex cursor-pointer items-baseline gap-2 px-3 py-1 ${index === active ? "bg-primary/15" : ""}`}
              >
                <span className="w-3 shrink-0 text-xs font-semibold text-muted-foreground">{changeLetter(file.changeType).letter}</span>
                <span className="shrink-0 font-mono">{name}</span>
                <span className="min-w-0 truncate text-xs text-muted-foreground">{file.path}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
