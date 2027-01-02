import { useEffect, useRef, useState } from "react";
import { useFocusTrap } from "@/lib/useFocusTrap";
import { scaledFixedMetrics } from "@/lib/uiScale";
import { isImeComposing } from "@/lib/utils";

// Per-column value filter dropdown shared by the grids that support filtering a
// column by its discrete values (My Reviews, PR search). The active selection is
// owned by the caller: `activeValues === undefined` means "(All)" (every value
// checked), an empty set means "none selected".
export function ColumnFilterDropdown({
  anchorRect,
  allValues,
  activeValues,
  onToggle,
  onClearAll,
  onUncheckAll,
  onClose,
  restoreFocusRef,
  fallbackFocusRef,
}: {
  anchorRect: DOMRect;
  allValues: string[];
  activeValues: Set<string> | undefined;
  onToggle: (value: string) => void;
  onClearAll: () => void;
  onUncheckAll: () => void;
  onClose: () => void;
  restoreFocusRef?: React.RefObject<HTMLElement | null>;
  /** Focused instead when clearing the filter auto-hid the column and its button. */
  fallbackFocusRef?: React.RefObject<HTMLElement | null>;
}) {
  const dropdownRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dropdownRef);
  const [search, setSearch] = useState("");

  useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      if (!dropdownRef.current?.contains(e.target as Node)) onClose();
    }
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [onClose]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (isImeComposing(e)) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    }
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  // On close, return focus to the filter button that opened the dropdown so
  // keyboard navigation resumes there instead of being stranded on <body>.
  // Deferred a frame so it wins over any post-close re-render focus. Skipped
  // while the popup's node is still attached: that is React StrictMode's
  // simulated unmount/remount (dev), which must not pull focus off the popup.
  useEffect(() => {
    const restore = restoreFocusRef;
    const dropdown = dropdownRef.current;
    return () => {
      window.setTimeout(() => {
        if (dropdown?.isConnected) return;
        const active = document.activeElement;
        if (active && active !== document.body) return;
        (restore?.current?.isConnected ? restore : fallbackFocusRef)?.current?.focus();
      }, 0);
    };
  }, [restoreFocusRef, fallbackFocusRef]);

  // Move focus between the dropdown's controls (search box, (All), value
  // checkboxes), wrapping at the ends.
  function moveFocus(delta: number) {
    const items = Array.from(
      dropdownRef.current?.querySelectorAll<HTMLElement>('[data-filter-item="true"]') ?? [],
    ).filter((el) => !el.hasAttribute("disabled"));
    if (items.length === 0) return;
    const active = document.activeElement as HTMLElement | null;
    const current = active ? items.indexOf(active) : -1;
    const next = (current + delta + items.length) % items.length;
    items[next]?.focus();
  }

  // Keep navigation/activation inside the dropdown; otherwise arrows reach the
  // grid behind it (the editable branch of its onKeyDown moves the row
  // selection) while the popup is open.
  function handleKeyDown(e: React.KeyboardEvent) {
    if (isImeComposing(e)) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      moveFocus(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      moveFocus(-1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.stopPropagation();
    }
  }

  const isAllChecked = activeValues === undefined;
  const anyChecked = isAllChecked || (activeValues?.size ?? 0) > 0;
  const filteredValues = search.trim()
    ? allValues.filter((value) => value.toLowerCase().includes(search.trim().toLowerCase()))
    : allValues;
  const m = scaledFixedMetrics(anchorRect);
  const top = Math.max(8, Math.min(m.bottom + 2, m.viewportHeight - 280));
  const left = Math.max(8, Math.min(m.left, m.viewportWidth - 208 - 8));

  return (
    <div
      ref={dropdownRef}
      role="dialog"
      aria-label="Filter values"
      onKeyDown={handleKeyDown}
      className="fixed z-50 w-52 rounded-md border border-border bg-popover shadow-lg"
      style={{ top, left }}
    >
      <div className="border-b border-border p-1.5">
        <input
          autoFocus
          data-filter-item="true"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search…"
          className="w-full rounded border border-input bg-field px-2 py-0.5 text-xs outline-none focus:ring-1 focus:ring-ring"
        />
      </div>
      <div className="flex items-center gap-1 border-b border-border p-1">
        <button
          type="button"
          data-filter-item="true"
          onClick={onClearAll}
          className={`flex-1 rounded px-2 py-0.5 text-left text-xs hover:bg-secondary ${
            isAllChecked ? "font-medium text-foreground" : "text-muted-foreground"
          }`}
        >
          (All)
        </button>
        <button
          type="button"
          data-filter-item="true"
          onClick={onUncheckAll}
          disabled={!anyChecked}
          className="rounded px-2 py-0.5 text-xs text-muted-foreground hover:bg-secondary disabled:cursor-default disabled:opacity-40"
        >
          Uncheck all
        </button>
      </div>
      <div className="max-h-44 overflow-auto p-1">
        {filteredValues.length === 0 ? (
          <p className="px-2 py-1 text-xs text-muted-foreground">No values</p>
        ) : (
          filteredValues.map((value) => {
            const checked = isAllChecked || (activeValues?.has(value) ?? false);
            return (
              <label
                key={value}
                className="flex cursor-pointer select-none items-center gap-1.5 rounded px-2 py-0.5 text-xs hover:bg-secondary"
              >
                <input
                  type="checkbox"
                  data-filter-item="true"
                  checked={checked}
                  onChange={() => onToggle(value)}
                  className="h-3 w-3"
                />
                <span className="truncate">{value || "(empty)"}</span>
              </label>
            );
          })
        )}
      </div>
    </div>
  );
}
