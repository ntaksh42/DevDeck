import { useLayoutEffect, type RefObject } from "react";

/** The scroll areas a preview can have: its main one, and the comments beside it. */
const PREVIEW_SCROLLERS = '[data-primary-preview="true"], [data-focus-pane="work-item-side"]';

/**
 * Shows a preview from its start when it changes to another item (`itemKey`).
 * The scroll areas are used again for the next item, and with its data already
 * cached no loading state comes in between to send them back to the start.
 * Before the paint and before other effects, so a jump to a comment still wins.
 */
export function useScrollToStart(rootRef: RefObject<HTMLElement | null>, itemKey: string | null) {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    for (const el of [root, ...root.querySelectorAll<HTMLElement>(PREVIEW_SCROLLERS)]) el.scrollTop = 0;
  }, [rootRef, itemKey]);
}
