import { useEffect, useRef } from "react";
import { isEditableTarget, isImeComposing } from "@/lib/utils";

export type ViewSwitchAction =
  | { type: "step"; delta: -1 | 1 }
  | { type: "index"; index: number };

type ShortcutKeyEvent = Pick<
  KeyboardEvent,
  "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "defaultPrevented" | "target"
> & {
  isComposing?: boolean;
  nativeEvent?: { isComposing?: boolean };
};

/**
 * Parses a keydown event on the Work Item Views screen into a view-switching
 * action:
 * - `[` / `]` or `Ctrl+PageUp` / `Ctrl+PageDown`: previous / next view
 * - `Ctrl+1`..`Ctrl+9`: jump directly to the 1st..9th view
 *
 * Returns null while typing in an editable control, composing via IME, or when
 * the event was already handled by a focused inner component (e.g. Result
 * comment mode's `[` / `]` note navigation).
 */
export function parseViewSwitchShortcut(event: ShortcutKeyEvent): ViewSwitchAction | null {
  if (event.defaultPrevented || isImeComposing(event) || isEditableTarget(event.target)) {
    return null;
  }

  if (!event.ctrlKey && !event.metaKey && !event.altKey) {
    if (event.key === "[") return { type: "step", delta: -1 };
    if (event.key === "]") return { type: "step", delta: 1 };
    return null;
  }

  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
    if (event.key === "PageUp") return { type: "step", delta: -1 };
    if (event.key === "PageDown") return { type: "step", delta: 1 };
    if (event.key >= "1" && event.key <= "9") {
      return { type: "index", index: Number(event.key) - 1 };
    }
  }

  return null;
}

/**
 * Resolves a parsed view-switch action against the current view list.
 * Stepping wraps around so cycling through saved views never hits a dead end;
 * numeric jumps return null when out of range.
 */
export function resolveViewSwitchIndex(
  action: ViewSwitchAction,
  currentIndex: number,
  count: number,
): number | null {
  if (count <= 0) return null;
  if (action.type === "step") {
    if (count <= 1) return null;
    const safeCurrent = currentIndex >= 0 && currentIndex < count ? currentIndex : 0;
    return (safeCurrent + action.delta + count) % count;
  }
  if (action.index < 0 || action.index >= count) return null;
  return action.index;
}

function isElementVisible(element: HTMLElement): boolean {
  if (element.closest("[inert], [aria-hidden='true'], [hidden]")) return false;
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const style = window.getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  return true;
}

/**
 * True while a modal dialog, alertdialog, popup menu, or inline popover is
 * visible, so view switching never fires behind an open overlay.
 */
export function hasBlockingViewSwitchOverlay(): boolean {
  const overlays = document.querySelectorAll<HTMLElement>(
    '[role="dialog"], [role="alertdialog"], [role="menu"], [aria-modal="true"], [data-view-switch-overlay="true"]',
  );
  return Array.from(overlays).some(isElementVisible);
}

/**
 * Registers window-level shortcuts for switching the active Work Item View
 * from anywhere on the Views screen (grid, preview, board, insights, or list).
 */
export function useViewSwitchShortcuts({
  disabled,
  viewsCount,
  selectedIndex,
  onSelectIndex,
}: {
  disabled: boolean;
  viewsCount: number;
  selectedIndex: number;
  onSelectIndex: (index: number, keepListFocus: boolean) => void;
}): void {
  const stateRef = useRef({ disabled, viewsCount, selectedIndex, onSelectIndex });
  stateRef.current = { disabled, viewsCount, selectedIndex, onSelectIndex };

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const {
        disabled: isDisabled,
        viewsCount: count,
        selectedIndex: current,
        onSelectIndex: select,
      } = stateRef.current;
      if (isDisabled || count === 0) return;
      const action = parseViewSwitchShortcut(event);
      if (!action || hasBlockingViewSwitchOverlay()) return;
      const nextIndex = resolveViewSwitchIndex(action, current, count);
      // Claim modifier combos (Ctrl+1..9, Ctrl+PageUp/Down) even when out of
      // range so the browser/WebView does not intercept them.
      if (event.ctrlKey || event.metaKey || nextIndex !== null) {
        event.preventDefault();
      }
      if (nextIndex === null || nextIndex === current) return;
      const active = document.activeElement;
      const keepListFocus =
        active instanceof HTMLElement && !!active.closest("[data-views-panel='true']");
      select(nextIndex, keepListFocus);
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
