import { useEffect, type RefObject } from "react";
import { indexBelow, zoomOf } from "./diffWindow";
import { DIFF_JUMPED, DIFF_ROWS_HELD } from "./useDiffPosition";

/** The first file section that reaches below `edge`. */
export function sectionBelow(pane: HTMLElement, edge: number): HTMLElement | undefined {
  const sections = pane.querySelectorAll<HTMLElement>("[data-diff-section]");
  return sections[indexBelow(sections, edge)];
}

/** What the reader sees at the top of the pane: a file that starts there, else a line of the file scrolled into. */
function topOfView(pane: HTMLElement, up = false): HTMLElement | undefined {
  const edge = pane.getBoundingClientRect().top;
  const section = sectionBelow(pane, edge + 1);
  if (section && section.getBoundingClientRect().top >= edge - 1) return section;
  const lines = (section ?? pane).querySelectorAll<HTMLElement>("[data-diff-line]");
  const line = lines[indexBelow(lines, edge + 1)];
  if (line || !section || !up) return line ?? section;
  // Scrolled up into a file still loading: it grows once its lines arrive, and what is read below it has to stay.
  const next = section.nextElementSibling as HTMLElement | null;
  return next && next.getBoundingClientRect().top < pane.getBoundingClientRect().bottom ? next : section;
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
    let up = false;
    const note = (el = topOfView(pane, up)) => {
      held = el ? { el, top: el.getBoundingClientRect().top, scrollTop: pane.scrollTop } : null;
    };
    // Not the top of the view: a file there that is still to be drawn would push the place jumped to out of it.
    const jumped = (event: Event) => note((event as CustomEvent<HTMLElement | null>).detail ?? undefined);
    const rowsHeld = (event: Event) => { if (held) held.scrollTop += (event as CustomEvent<number>).detail; };
    // The view can have been scrolled since, with that event still to come: only what goes beyond the scrolling is made up for.
    const hold = () => {
      if (held?.el.isConnected) {
        const scrolledBy = pane.scrollTop - held.scrollTop;
        // At the end of a page that got shorter, the browser itself pulled the view up: that is no scrolling.
        const pulled = scrolledBy < 0 && pane.scrollTop >= pane.scrollHeight - pane.clientHeight - 1;
        const zoom = zoomOf(pane);
        if (!pulled) held.top -= scrolledBy * zoom;
        const moved = (held.el.getBoundingClientRect().top - held.top) / zoom;
        if (Math.abs(moved) >= 1) pane.scrollTop += moved;
        held.scrollTop = pane.scrollTop;
        // Without scrolling the place stays as noted: what is left below a pixel would add up over many files.
        if (scrolledBy === 0) return;
        up = scrolledBy < 0;
      }
      note();
    };
    const scrolled = () => {
      if (pane.scrollTop === held?.scrollTop) return;
      up = !!held && pane.scrollTop < held.scrollTop;
      note();
    };
    pane.style.overflowAnchor = "none";
    note();
    // Lines drawn between two frames are made up for at once: the next scroll
    // event would note the place they pushed the view to.
    const drawn = new MutationObserver(hold);
    drawn.observe(page, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
    const resized = new ResizeObserver(hold);
    resized.observe(page);
    pane.addEventListener("scroll", scrolled, { passive: true });
    pane.addEventListener(DIFF_JUMPED, jumped);
    pane.addEventListener(DIFF_ROWS_HELD, rowsHeld);
    return () => {
      pane.style.overflowAnchor = "";
      drawn.disconnect();
      resized.disconnect();
      pane.removeEventListener("scroll", scrolled);
      pane.removeEventListener(DIFF_JUMPED, jumped);
      pane.removeEventListener(DIFF_ROWS_HELD, rowsHeld);
    };
  }, [scrollRef, pageRef]);
}

/**
 * Keeps the line at the top of a single file there when the pane gets wider or
 * narrower and the lines above it wrap anew. The page of all files has
 * `useHoldPlace` for this.
 */
export function useHoldWidth(scrollRef: RefObject<HTMLElement | null> | undefined, fileRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const pane = scrollRef?.current;
    const file = fileRef.current;
    if (!pane || !file || file.closest("[data-diff-section]") || typeof ResizeObserver === "undefined") return;
    let width = pane.clientWidth;
    let held: { el: HTMLElement; top: number } | null = null;
    // From the pane's own edge: a bar opening above it moves both.
    const topOf = (el: HTMLElement) => (el.getBoundingClientRect().top - pane.getBoundingClientRect().top) / zoomOf(pane);
    const note = () => {
      // Kept while it is in place, or the fractions of a pixel would add up while the width is dragged.
      if (held?.el.isConnected && Math.abs(topOf(held.el) - held.top) < 1) return;
      const el = pane.scrollTop > 0 ? topOfView(pane) : undefined;
      held = el ? { el, top: topOf(el) } : null;
    };
    const observer = new ResizeObserver(() => {
      if (pane.clientWidth !== width && held?.el.isConnected) {
        const moved = topOf(held.el) - held.top;
        if (Math.abs(moved) >= 1) pane.scrollTop += moved;
      }
      width = pane.clientWidth;
      note();
    });
    // Once the lines have wrapped anew, only the observer may note their place.
    const onScroll = () => { if (pane.clientWidth === width) note(); };
    // The drawn rows of this file being made up for is no jump; that is sent from inside the pane.
    const onJump = (event: Event) => { if (event.target === pane) note(); };
    note();
    observer.observe(pane);
    observer.observe(file);
    pane.addEventListener("scroll", onScroll, { passive: true });
    pane.addEventListener(DIFF_JUMPED, onJump);
    return () => {
      observer.disconnect();
      pane.removeEventListener("scroll", onScroll);
      pane.removeEventListener(DIFF_JUMPED, onJump);
    };
  }, [scrollRef, fileRef]);
}
