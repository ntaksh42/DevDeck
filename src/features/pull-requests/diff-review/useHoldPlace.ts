import { useEffect, type RefObject } from "react";
import { indexBelow, zoomOf } from "./diffWindow";
import { holdPane, watchPane } from "./paneSlack";
import { DIFF_JUMPED, DIFF_ROWS_HELD } from "./useDiffPosition";

/** Strips SplitScroller's horizontal offset so sideways scrolling does not trigger vertical height corrections. */
const withoutDiffX = (style: string | null) =>
  (style ?? "").replace(/--diff-x\s*:[^;]*;?/g, "").trim();

const isOwnStyleMutation = (pane: HTMLElement, change: MutationRecord): boolean => {
  if (change.type !== "attributes" || change.attributeName !== "style") return false;
  const target = change.target as Element;
  if (target === pane || target.hasAttribute?.("data-diff-slack")) return true;
  return withoutDiffX(change.oldValue) === withoutDiffX(target.getAttribute("style"));
};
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
  const at = indexBelow(lines, edge + 1);
  const line = lines[at];
  // A comment is at the top: from the line above it, or writing more in it would push the page up.
  if (at > 0 && line && line.getBoundingClientRect().top > edge + 1) return lines[at - 1];
  if (line || !section || !up) return line ?? section;
  // Scrolled up into a file still loading: it grows once its lines arrive, and what is read below it has to stay.
  const next = section.nextElementSibling as HTMLElement | null;
  return next && next.getBoundingClientRect().top < pane.getBoundingClientRect().bottom ? next : section;
}

/**
 * Keeps the text where it is when something above the view gets taller or
 * shorter: a file drawn on the page of all files, a comment, lines wrapped
 * anew. Replaces the browser's own scroll anchoring, which makes up for only
 * some of several files drawn at once, and for drawn rows a second time.
 * A file on the page of all files leaves this to the page.
 */
export function useHoldPlace(scrollRef: RefObject<HTMLElement | null> | undefined, pageRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const pane = scrollRef?.current;
    const page = pageRef.current;
    if (!pane || !page || page.closest("[data-diff-section]") || typeof ResizeObserver === "undefined") return;
    const allFiles = !!page.querySelector("[data-diff-section]");
    // From the pane's own edge: a bar opening above it moves both.
    const topOf = (el: HTMLElement) => el.getBoundingClientRect().top - pane.getBoundingClientRect().top;
    let held: { el: HTMLElement; top: number; scrollTop: number } | null = null;
    let up = false;
    const note = (el = topOfView(pane, up)) => {
      // At its start a file shows what is added there.
      held = el && (allFiles || pane.scrollTop > 0) ? { el, top: topOf(el), scrollTop: pane.scrollTop } : null;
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
        let moved: number;
        if (pulled) {
          // A shrink below the view lowers scrollTop without moving the content above it; only growth beyond that is real drift.
          moved = Math.max(0, (topOf(held.el) - held.top) / zoom + scrolledBy);
        } else {
          held.top -= scrolledBy * zoom;
          moved = (topOf(held.el) - held.top) / zoom;
        }
        if (Math.abs(moved) >= 1 && holdPane(pane, moved) == null) return note();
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
    const unwatch = watchPane(pane);
    note();
    // Lines drawn between two frames are made up for at once: the next scroll
    // event would note the place they pushed the view to.
    const resized = new ResizeObserver(hold);
    // Comments on the whole file stand above its lines, beside `page`.
    const watchAll = () => { for (const part of allFiles ? [page] : pane.children) resized.observe(part); };
    const drawn = new MutationObserver((changes) => {
      if (changes.some(({ type, target }) => type === "childList" && target === pane)) watchAll();
      if (changes.every((change) => isOwnStyleMutation(pane, change))) return;
      hold();
    });
    drawn.observe(allFiles ? page : pane, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style"],
      attributeOldValue: true,
    });
    watchAll();
    pane.addEventListener("scroll", scrolled, { passive: true });
    pane.addEventListener(DIFF_JUMPED, jumped);
    pane.addEventListener(DIFF_ROWS_HELD, rowsHeld);
    return () => {
      unwatch();
      pane.style.overflowAnchor = "";
      drawn.disconnect();
      resized.disconnect();
      pane.removeEventListener("scroll", scrolled);
      pane.removeEventListener(DIFF_JUMPED, jumped);
      pane.removeEventListener(DIFF_ROWS_HELD, rowsHeld);
    };
  }, [scrollRef, pageRef]);
}
