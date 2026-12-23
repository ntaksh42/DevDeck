import { useEffect, type RefObject } from "react";
import { DIFF_JUMPED } from "./useDiffPosition";

/** What the reader sees at the top of the pane: a file that starts there, else a line of the file scrolled into. */
function topOfView(pane: HTMLElement): HTMLElement | undefined {
  const edge = pane.getBoundingClientRect().top;
  const below = (el: HTMLElement) => el.getBoundingClientRect().bottom > edge + 1;
  const section = [...pane.querySelectorAll<HTMLElement>("[data-diff-section]")].find(below);
  if (!section || section.getBoundingClientRect().top >= edge - 1) return section;
  return [...section.querySelectorAll<HTMLElement>("[data-diff-line]")].find(below) ?? section;
}

/**
 * Keeps the page of all files where it is when a file above the view is drawn
 * and takes more space than was kept for it. Replaces the browser's own scroll
 * anchoring, which makes up for only some of several files drawn at once.
 */
export function useHoldPlace(scrollRef: RefObject<HTMLElement | null>, pageRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const pane = scrollRef.current;
    const page = pageRef.current;
    if (!pane || !page || typeof ResizeObserver === "undefined") return;
    let held: { el: HTMLElement; top: number; scrollTop: number } | null = null;
    const note = () => {
      const el = topOfView(pane);
      held = el ? { el, top: el.getBoundingClientRect().top, scrollTop: pane.scrollTop } : null;
    };
    // The view can have been scrolled since, with that event still to come: only what goes beyond the scrolling is made up for.
    const hold = () => {
      if (held?.el.isConnected) {
        held.top -= pane.scrollTop - held.scrollTop;
        const moved = held.el.getBoundingClientRect().top - held.top;
        if (Math.abs(moved) >= 1) pane.scrollTop += moved;
        held.scrollTop = pane.scrollTop;
        // The place stays as noted: what is left below a pixel would add up over many files.
        return;
      }
      note();
    };
    const scrolled = () => { if (pane.scrollTop !== held?.scrollTop) note(); };
    pane.style.overflowAnchor = "none";
    note();
    // Lines drawn between two frames are made up for at once: the next scroll
    // event would note the place they pushed the view to.
    const drawn = new MutationObserver(hold);
    drawn.observe(page, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
    const resized = new ResizeObserver(hold);
    resized.observe(page);
    pane.addEventListener("scroll", scrolled, { passive: true });
    pane.addEventListener(DIFF_JUMPED, note);
    return () => {
      pane.style.overflowAnchor = "";
      drawn.disconnect();
      resized.disconnect();
      pane.removeEventListener("scroll", scrolled);
      pane.removeEventListener(DIFF_JUMPED, note);
    };
  }, [scrollRef, pageRef]);
}
