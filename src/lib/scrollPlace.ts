import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Starts at the top when a pane shows another item. React keeps the pane's
 * element, and with it the place the item before was scrolled to. New data for
 * the same `itemKey` leaves the reader where they are.
 */
export function useTopOnNewItem(itemKey: string, ...panes: RefObject<HTMLElement | null>[]): void {
  const shown = useRef(itemKey);
  useLayoutEffect(() => {
    if (shown.current === itemKey) return;
    shown.current = itemKey;
    for (const pane of panes) if (pane.current) pane.current.scrollTop = 0;
  });
}

/** Keys that scroll the page unless they are typed into a text box. */
const SCROLL_KEYS = new Set(["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown"]);

/**
 * Runs `reveal` again whenever `content` changes its size, so that what is
 * focused stays in view while pictures and snippets around it load. Ends when
 * the focus moves on, and as soon as the reader scrolls: they are looking
 * elsewhere, and content arriving later must not pull them back.
 */
export function keepInView(content: Element, isFocused: () => boolean, reveal: () => void): void {
  if (typeof ResizeObserver === "undefined") return;
  const stop = () => {
    observer.disconnect();
    window.removeEventListener("wheel", onWheel, true);
    window.removeEventListener("touchmove", stop, true);
    window.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("focusout", stop, true);
  };
  const observer = new ResizeObserver(() => (isFocused() ? reveal() : stop()));
  // Ctrl + wheel zooms.
  const onWheel = (event: WheelEvent) => { if (!event.ctrlKey && !event.metaKey) stop(); };
  // A press on a scroll area itself, not on something in it, is on its scroll bar.
  const onPointerDown = (event: PointerEvent) => {
    if (event.target instanceof Element && event.target !== content && event.target.contains(content)) stop();
  };
  const onKey = (event: KeyboardEvent) => {
    if (SCROLL_KEYS.has(event.key) && !(event.target instanceof Element && event.target.matches("input, textarea"))) stop();
  };
  observer.observe(content);
  window.addEventListener("wheel", onWheel, { capture: true, passive: true });
  window.addEventListener("touchmove", stop, { capture: true, passive: true });
  window.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("focusout", stop, true);
}
