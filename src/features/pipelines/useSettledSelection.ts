import { useEffect, useState } from "react";

const SETTLE_MS = 150;
let lastSelectionAt = Number.NEGATIVE_INFINITY;

/**
 * False while the selection is moving fast (a held arrow key), so the runs that
 * are only passed over cost no API requests. A single step is settled at once.
 * Call it from a component that is keyed by the selection.
 */
export function useSettledSelection(hasSelection: boolean): boolean {
  const [settled, setSettled] = useState(() => performance.now() - lastSelectionAt > SETTLE_MS);
  useEffect(() => {
    if (!hasSelection) return;
    lastSelectionAt = performance.now();
    const timer = window.setTimeout(() => setSettled(true), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [hasSelection]);
  return settled;
}
