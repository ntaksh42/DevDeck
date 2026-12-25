import { useCallback, useEffect, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { useLatestRef } from "@/lib/useLatestRef";
import { handlePreviewZoomKey } from "@/lib/usePreviewZoom";
import {
  clampDiffZoom,
  DEFAULT_DIFF_ZOOM,
  DIFF_ZOOM_STEP,
  MAX_DIFF_ZOOM,
  MIN_DIFF_ZOOM,
  type ReviewPrefs,
} from "./reviewPrefs";

/** Accumulated pixel delta needed before a fine wheel / trackpad pinch steps the zoom. */
export const WHEEL_ZOOM_THRESHOLD = 50;

export function stepDiffZoom(current: number, direction: 1 | -1): number {
  return clampDiffZoom(current + direction * DIFF_ZOOM_STEP);
}

/**
 * Handles Ctrl/Cmd + mouse wheel (and trackpad pinch, which browsers report as
 * a Ctrl+wheel event) over the diff scroll pane. Registered as non-passive so
 * `preventDefault()` blocks native page zoom and scrolling.
 */
export function useDiffWheelZoom(
  scrollRef: RefObject<HTMLDivElement | null>,
  onStep: (direction: 1 | -1) => void,
): void {
  const stepRef = useLatestRef(onStep);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let pending = 0;
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.deltaY === 0) return;
      if (event.deltaMode !== 0 || Math.abs(event.deltaY) >= WHEEL_ZOOM_THRESHOLD) {
        pending = 0;
        stepRef.current(event.deltaY < 0 ? 1 : -1);
        return;
      }
      if (pending !== 0 && Math.sign(pending) !== Math.sign(event.deltaY)) pending = 0;
      pending += event.deltaY;
      while (Math.abs(pending) >= WHEEL_ZOOM_THRESHOLD) {
        stepRef.current(pending < 0 ? 1 : -1);
        pending -= Math.sign(pending) * WHEEL_ZOOM_THRESHOLD;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [scrollRef, stepRef]);
}

export function useDiffZoom(
  scrollRef: RefObject<HTMLDivElement | null>,
  zoom: number,
  savePref: <K extends keyof ReviewPrefs>(key: K, value: ReviewPrefs[K] | ((current: ReviewPrefs[K]) => ReviewPrefs[K])) => void,
) {
  const step = useCallback(
    (direction: 1 | -1) => savePref("zoom", (current) => stepDiffZoom(current, direction)),
    [savePref],
  );
  const zoomIn = useCallback(() => step(1), [step]);
  const zoomOut = useCallback(() => step(-1), [step]);
  const resetZoom = useCallback(() => savePref("zoom", DEFAULT_DIFF_ZOOM), [savePref]);

  useDiffWheelZoom(scrollRef, step);

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      if (!handlePreviewZoomKey(event, { zoomIn, zoomOut, resetZoom })) return false;
      // Keep the global UI scale shortcuts from reacting to the same key press.
      event.stopPropagation();
      return true;
    },
    [zoomIn, zoomOut, resetZoom],
  );

  return {
    zoom,
    canZoomIn: zoom < MAX_DIFF_ZOOM,
    canZoomOut: zoom > MIN_DIFF_ZOOM,
    zoomIn,
    zoomOut,
    resetZoom,
    handleKeyDown,
  };
}
