import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { ReviewPrefs, useReviewPrefs } from "./reviewPrefs";

/** Below this width each half of the split view shows about 45 characters or fewer. */
export const MIN_SPLIT_WIDTH = 800;

type SavePref = ReturnType<typeof useReviewPrefs>[1];

/**
 * The view settings with Split shown as Unified while the diff is too narrow for two halves. The
 * saved setting stays; choosing Split in a narrow diff holds until it has been wide again.
 */
export function useAutoUnified(
  pane: RefObject<HTMLElement | null>,
  saved: ReviewPrefs,
  save: SavePref,
  /** Called just before the layout changes by itself. */
  beforeChange: () => void,
) {
  const [narrow, setNarrow] = useState(false);
  const [splitAnyway, setSplitAnyway] = useState(false);
  const now = useRef({ narrow, splitAnyway, split: saved.split, beforeChange });
  now.current = { narrow, splitAnyway, split: saved.split, beforeChange };
  useLayoutEffect(() => {
    const element = pane.current;
    if (!element) return;
    const measure = (first: boolean) => {
      const { width } = element.getBoundingClientRect();
      const next = width < MIN_SPLIT_WIDTH;
      // Without a width the pane is not laid out, as while the Overview covers it.
      if (width === 0 || next === now.current.narrow) return;
      if (!first && now.current.split && !now.current.splitAnyway) now.current.beforeChange();
      setNarrow(next);
      if (!next) setSplitAnyway(false);
    };
    measure(true);
    const observer = new ResizeObserver(() => measure(false));
    observer.observe(element);
    return () => observer.disconnect();
  }, [pane]);

  const asUnified = saved.split && narrow && !splitAnyway;
  const update: SavePref = (key, value) => {
    if (key !== "split" || !narrow) return save(key, value);
    const next = typeof value === "function" ? (value as unknown as (current: boolean) => boolean)(saved.split && !asUnified) : (value as boolean);
    setSplitAnyway(next);
    if (next) save("split", true);
  };
  return { prefs: asUnified ? { ...saved, split: false } : saved, savePref: update, asUnified };
}
