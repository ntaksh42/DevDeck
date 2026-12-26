import { useCallback, useEffect, useState } from "react";
import { writeStoredString } from "@/lib/storage";
import { clamp, storedNumber } from "@/lib/utils";

const STORAGE_KEY = "azdodeck:view:previewZoom:v1";
const MIN_ZOOM = 0.7;
const MAX_ZOOM = 1.6;
const DEFAULT_ZOOM = 1;
const ZOOM_STEP = 0.1;

// Shared across every preview panel (work items, PRs, commits) so zooming in
// one view keeps that scale when switching to another.
export function usePreviewZoom() {
  const [zoom, setZoom] = useState(() => storedNumber(STORAGE_KEY, DEFAULT_ZOOM, MIN_ZOOM, MAX_ZOOM));

  useEffect(() => {
    writeStoredString(STORAGE_KEY, String(zoom));
  }, [zoom]);

  const zoomIn = useCallback(() => {
    setZoom((current) => clamp(Math.round((current + ZOOM_STEP) * 100) / 100, MIN_ZOOM, MAX_ZOOM));
  }, []);

  const zoomOut = useCallback(() => {
    setZoom((current) => clamp(Math.round((current - ZOOM_STEP) * 100) / 100, MIN_ZOOM, MAX_ZOOM));
  }, []);

  const resetZoom = useCallback(() => setZoom(DEFAULT_ZOOM), []);

  return {
    canZoomIn: zoom < MAX_ZOOM,
    canZoomOut: zoom > MIN_ZOOM,
    resetZoom,
    zoom,
    zoomIn,
    zoomOut,
  };
}

// Windows virtual key (VK_OEM_PLUS) of the key that carries "+" on every layout.
const PLUS_KEY_CODE = 187;

/**
 * True for the "+" key with or without Shift. On a Japanese layout the
 * unshifted key types ";", so `key` alone misses it. The key code tells it
 * apart from the US ";" key (186).
 */
export function isZoomInKey(event: { key: string; keyCode?: number }): boolean {
  return event.key === "=" || event.key === "+" || event.keyCode === PLUS_KEY_CODE;
}

/**
 * Ctrl/Cmd +, -, 0 zoom a preview, matching the zoom buttons' tooltips. Call it
 * before any editable-target bailout so it also works while a text field has
 * focus, like a browser's own zoom keys. Returns true when it handled the key.
 */
export function handlePreviewZoomKey(
  event: { key: string; keyCode?: number; ctrlKey: boolean; metaKey: boolean; altKey: boolean; preventDefault: () => void },
  zoom: { zoomIn: () => void; zoomOut: () => void; resetZoom: () => void },
): boolean {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
  if (isZoomInKey(event)) zoom.zoomIn();
  else if (event.key === "-" || event.key === "_") zoom.zoomOut();
  else if (event.key === "0") zoom.resetZoom();
  else return false;
  event.preventDefault();
  return true;
}
