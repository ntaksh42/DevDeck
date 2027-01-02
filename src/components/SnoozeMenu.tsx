import { useEffect, useId, useRef, useState } from "react";
import { useFocusTrap } from "@/lib/useFocusTrap";
import { scaledFixedMetrics } from "@/lib/uiScale";
import {
  SNOOZE_PRESETS,
  localInputToIso,
  presetToIso,
} from "@/lib/snoozePresets";

// Anchored popover for choosing a snooze deadline: fixed presets plus a custom
// local datetime. Calls onSnooze with a UTC ISO8601 instant and closes. The
// optional props let other "pick a time" flows (e.g. Inbox reminders) reuse the
// same keyboard behavior with their own wording and one extra action.
export function SnoozeMenu({
  anchorRect,
  onSnooze,
  onClose,
  title = "Snooze until",
  note,
  confirmLabel = "Snooze until selected",
  extraAction,
}: {
  anchorRect: DOMRect;
  onSnooze: (snoozeUntil: string) => void;
  onClose: () => void;
  title?: string;
  /** One line under the title (e.g. what the choice does). */
  note?: string;
  confirmLabel?: string;
  /** An item after the presets, e.g. cancelling an existing reminder. */
  extraAction?: { label: string; onSelect: () => void };
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [customValue, setCustomValue] = useState("");
  // A past deadline would be accepted but never hide the item, so only a future
  // custom value can be confirmed.
  const customIso = localInputToIso(customValue);
  const customIsPast = customIso !== null && new Date(customIso).getTime() <= Date.now();
  const confirmableIso = customIsPast ? null : customIso;

  // Focus the first preset on open so the whole flow (Z → arrows → Enter) is
  // keyboard-driven without touching the mouse. On unmount, return focus to the
  // grid container so keyboard navigation resumes from the grid (and never gets
  // stranded on the preview pane). The grid is looked up fresh at restore time
  // because a re-render — e.g. after confirming a snooze removes the row — can
  // replace its DOM node. Deferred a frame so it wins over the grid's own
  // post-data-change focus restore.
  const customInputId = useId();
  useFocusTrap(menuRef);
  useEffect(() => {
    const menu = menuRef.current;
    const first = menu?.querySelector<HTMLElement>(
      '[data-snooze-item="true"]',
    );
    first?.focus();
    return () => {
      window.setTimeout(() => {
        // StrictMode re-runs this effect without unmounting; only a menu that
        // actually left the DOM should hand focus back to the grid.
        if (menu?.isConnected) return;
        const active = document.activeElement;
        if (active && active !== document.body) return;
        document
          .querySelector<HTMLElement>('[data-primary-grid="true"]')
          ?.focus();
      }, 0);
    };
  }, []);

  useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      if (!menuRef.current?.contains(e.target as Node)) onClose();
    }
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [onClose]);

  // While the menu is open, no keystroke should reach the grid behind it. This
  // capture-phase listener runs before the grid's bubble-phase onKeyDown, so
  // stopping propagation here keeps arrows, Enter, and the grid's single-letter
  // shortcuts from moving the row selection even when focus has slipped out of
  // the menu (e.g. onto <body> in the frame right after Z opens it, before the
  // first preset takes focus). Keys typed inside the menu — notably the custom
  // datetime field — are left alone for the menu's own React handler.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      // 1-9 pick a preset, except while typing in the custom date field.
      const preset = /^[1-9]$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey
        ? SNOOZE_PRESETS[Number(e.key) - 1]
        : undefined;
      if (preset && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        e.stopPropagation();
        onSnooze(presetToIso(preset));
        return;
      }
      if (menuRef.current?.contains(e.target as Node)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "ArrowDown") {
        moveFocus(1);
      } else if (e.key === "ArrowUp") {
        moveFocus(-1);
      }
    }
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [onClose, onSnooze]);

  // Up/Down move focus between the focusable controls (presets, the custom
  // input, the confirm button), wrapping at the ends.
  function moveFocus(delta: number) {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[data-snooze-item="true"]') ??
        [],
    ).filter((el) => !el.hasAttribute("disabled"));
    if (items.length === 0) return;
    const active = document.activeElement as HTMLElement | null;
    const current = active ? items.indexOf(active) : -1;
    const next = (current + delta + items.length) % items.length;
    items[next]?.focus();
  }

  function handleMenuKeyDown(e: React.KeyboardEvent) {
    // Keep navigation and activation inside the menu; otherwise the owning grid
    // also handles arrows (moving the row selection) and Enter.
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

  const m = scaledFixedMetrics(anchorRect);
  const top = Math.max(8, Math.min(m.bottom + 2, m.viewportHeight - (note || extraAction ? 360 : 280)));
  const left = Math.max(8, Math.min(m.left, m.viewportWidth - 240 - 8));

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={title}
      onKeyDown={handleMenuKeyDown}
      className="fixed z-50 w-60 rounded-md border border-border bg-popover shadow-lg"
      style={{ top, left }}
    >
      <div className="border-b border-border px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </div>
      {note ? <p className="px-2 pt-1.5 text-xs text-muted-foreground">{note}</p> : null}
      <div className="p-1">
        {SNOOZE_PRESETS.map((preset, presetIndex) => (
          <button
            key={preset.id}
            type="button"
            role="menuitem"
            data-snooze-item="true"
            onClick={() => onSnooze(presetToIso(preset))}
            aria-keyshortcuts={String(presetIndex + 1)}
            className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-secondary focus:outline-none focus:ring-1 focus:ring-ring focus:bg-secondary"
          >
            <kbd className="w-3 shrink-0 font-mono text-2xs text-muted-foreground">{presetIndex + 1}</kbd>
            <span className="min-w-0 flex-1">{preset.label}</span>
          </button>
        ))}
        {extraAction ? (
          <button
            type="button"
            role="menuitem"
            data-snooze-item="true"
            onClick={extraAction.onSelect}
            className="mt-1 flex w-full items-center gap-2 rounded border-t border-border px-2 py-1 text-left text-sm hover:bg-secondary focus:outline-none focus:ring-1 focus:ring-ring focus:bg-secondary"
          >
            <span className="w-3 shrink-0" />
            <span className="min-w-0 flex-1">{extraAction.label}</span>
          </button>
        ) : null}
      </div>
      <div className="border-t border-border p-2">
        <label htmlFor={customInputId} className="mb-1 block text-xs text-muted-foreground">
          Custom date &amp; time
        </label>
        <input
          id={customInputId}
          type="datetime-local"
          value={customValue}
          data-snooze-item="true"
          onChange={(e) => setCustomValue(e.target.value)}
          aria-invalid={customIsPast}
          onKeyDown={(e) => {
            // Enter in the field confirms the custom value directly.
            if (e.key === "Enter" && confirmableIso) {
              e.preventDefault();
              onSnooze(confirmableIso);
            }
          }}
          className="w-full rounded border border-input bg-field px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-ring"
        />
        {customIsPast ? (
          <p role="alert" className="mt-1 text-xs text-destructive">
            Choose a date and time in the future.
          </p>
        ) : null}
        <button
          type="button"
          data-snooze-item="true"
          disabled={!confirmableIso}
          onClick={() => {
            if (confirmableIso) onSnooze(confirmableIso);
          }}
          className="mt-1.5 w-full rounded border border-border bg-card px-2 py-1 text-xs hover:bg-secondary focus:outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}
