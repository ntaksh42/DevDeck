import { useLayoutEffect, useRef, type RefObject } from "react";
import { listBlocks } from "./resultAnchoring";

type Place = { text: string; offset: number; top: number };

/** The block at the top of the view, or null at the start of the document. */
export function readPlace(win: Window): Place | null {
  if (!win.document.body || win.scrollY < 1) return null;
  const block = listBlocks(win.document).find((element) => element.getBoundingClientRect().bottom > 0);
  return { text: block?.textContent?.trim() ?? "", offset: block?.getBoundingClientRect().top ?? 0, top: win.scrollY };
}

/**
 * Keeps the reading place when the agent writes a newer result: the frame then loads a new document,
 * which starts at its top. Returns what to call with the loaded document.
 */
export function useResultPlace(frameRef: RefObject<HTMLIFrameElement | null>, itemKey: string, html: string) {
  const shown = useRef({ itemKey, html });
  const place = useRef<Place | null>(null);
  // The frame still has the old document here; it loads the new one after this.
  useLayoutEffect(() => {
    const before = shown.current;
    if (before.itemKey === itemKey && before.html === html) return;
    shown.current = { itemKey, html };
    const win = frameRef.current?.contentWindow;
    place.current = before.itemKey === itemKey && win ? readPlace(win) : null;
  }, [frameRef, itemKey, html]);

  return (doc: Document) => {
    const to = place.current;
    place.current = null;
    const win = doc.defaultView;
    if (!to || !win) return;
    // The same text can be there more than once: the one nearest to its old place.
    const tops = to.text
      ? listBlocks(doc).filter((element) => element.textContent?.trim() === to.text).map((element) => element.getBoundingClientRect().top - to.offset)
      : [];
    win.scrollTo(0, tops.length ? tops.reduce((best, top) => (Math.abs(top - to.top) < Math.abs(best - to.top) ? top : best)) : to.top);
  };
}
