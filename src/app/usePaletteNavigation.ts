import { useCallback, useEffect, useState } from "react";
import { focusPrimaryGrid } from "@/lib/utils";
import type { View } from "./types";

/** Wait for lazy views and dock contents before overriding mount autofocus. */
const FOCUS_TARGETS =
  "[data-primary-grid='true'], [data-grid-focus-fallback='true'], [data-focus-pane='grid'], [data-focus-pane='board']";

export function usePaletteNavigation(setView: (view: View) => void, currentView?: View) {
  // `stale` holds the previous view's lists, which stay mounted while a lazy
  // destination loads and must not take the focus meant for the new one.
  const [request, setRequest] = useState<{ stale: Set<Element> } | null>(null);
  useEffect(() => {
    if (!request) return;
    const fresh = (element: HTMLElement | null) => (element && !request.stale.has(element) ? element : null);
    let timer: number;
    const observer = new MutationObserver(schedule);
    function stop() {
      window.clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener("keydown", stop, true);
      window.removeEventListener("pointerdown", stop, true);
    }
    function schedule() {
      window.clearTimeout(timer);
      // A board is entered at its header, unless a run is selected. Finish before the next
      // interaction instead of refocusing its header on every DOM mutation.
      const header = fresh(document.querySelector<HTMLElement>(
        "[data-board-header][data-grid-focus-fallback='true']",
      ));
      if (header && !document.querySelector("[data-primary-grid='true'] [aria-selected='true']")) {
        header.focus();
        if (document.activeElement === header) {
          stop();
          return;
        }
      }
      timer = window.setTimeout(() => {
        const grid = fresh(document.querySelector<HTMLElement>("[data-primary-grid='true']"));
        if (grid) {
          focusPrimaryGrid(grid);
          if (grid.contains(document.activeElement)) stop();
        } else {
          const fallback = fresh(document.querySelector<HTMLElement>("[data-grid-focus-fallback='true']"))
            ?? fresh(document.querySelector<HTMLElement>("[data-focus-pane='grid'], [data-focus-pane='board']"));
          // Keep watching: a list that is still loading replaces its
          // placeholder with the grid, which should then take focus.
          if (fallback && !fallback.contains(document.activeElement)) fallback.focus();
        }
      }, 0);
    }
    observer.observe(document.body, { childList: true, subtree: true });
    // Capture: a control may keep its key from bubbling to the window.
    window.addEventListener("keydown", stop, true);
    window.addEventListener("pointerdown", stop, true);
    schedule();
    return stop;
  }, [request]);
  return useCallback((view: View) => {
    const stale = view === currentView ? [] : Array.from(document.querySelectorAll(FOCUS_TARGETS));
    setView(view);
    setRequest({ stale: new Set(stale) });
  }, [setView, currentView]);
}
