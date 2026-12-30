import { useLayoutEffect, useRef, type RefObject } from "react";

/** The scroll areas a preview can have: its main one, and the comments beside it. */
const PREVIEW_SCROLLERS = '[data-primary-preview="true"], [data-focus-pane="work-item-side"]';
/** Longer than the browser animates one scroll key. */
const HOLD_MS = 400;
/** The reader, or a jump to a comment, moves on in the new item. */
const MOVES_ON = ["wheel", "touchmove", "pointerdown", "keydown", "focusin"] as const;

/**
 * Shows a preview from its start when it changes to another item (`itemKey`).
 * The scroll areas are used again for the next item, and with its data already
 * cached no loading state comes in between to send them back to the start.
 * Before the paint and before other effects, so a jump to a comment still wins.
 */
export function useScrollToStart(rootRef: RefObject<HTMLElement | null>, itemKey: string | null) {
  const moving = useRef(new Set<EventTarget>());
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    for (const el of [root, ...root.querySelectorAll<HTMLElement>(PREVIEW_SCROLLERS)]) el.scrollTop = 0;

    // The animation of a scroll key (End, Page Down) goes on after the reset
    // and would leave the new item part way down: hold those areas at the start.
    const held = new Set(moving.current);
    const release = () => held.clear();
    const timer = window.setTimeout(release, HOLD_MS);
    const onScroll = ({ target }: Event) => {
      if (!(target instanceof HTMLElement)) return;
      moving.current.add(target);
      if (held.has(target)) target.scrollTop = 0;
    };
    const onScrollEnd = ({ target }: Event) => {
      if (target) moving.current.delete(target);
    };
    root.addEventListener("scroll", onScroll, true);
    root.addEventListener("scrollend", onScrollEnd, true);
    for (const type of MOVES_ON) root.addEventListener(type, release, { capture: true, passive: true });
    return () => {
      window.clearTimeout(timer);
      root.removeEventListener("scroll", onScroll, true);
      root.removeEventListener("scrollend", onScrollEnd, true);
      for (const type of MOVES_ON) root.removeEventListener(type, release, true);
    };
  }, [rootRef, itemKey]);
}
