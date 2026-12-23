import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PullRequestSummary } from "@/lib/azdoCommands";
import { prSearchKey } from "./prSearchState";
import { PR_SEARCH_ROW_HEIGHT } from "./PrSearchTypes";

export function usePrSearchSelection(rows: PullRequestSummary[], resetKey: number | undefined, scroller: HTMLElement | null) {
  const [key, setKey] = useState<string | null>(null);
  const indexes = useMemo(() => {
    const byKey = new Map<string, number>();
    rows.forEach((row, index) => {
      const id = prSearchKey(row);
      if (!byKey.has(id)) byKey.set(id, index);
    });
    return byKey;
  }, [rows]);
  const previous = useRef({ indexes, resetKey });
  const focused = scroller?.contains(document.activeElement) ?? false;
  const foundIndex = key ? indexes.get(key) ?? -1 : -1;
  const selectedIndex = foundIndex < 0 ? 0 : foundIndex;
  useLayoutEffect(() => {
    const prior = previous.current;
    previous.current = { indexes, resetKey };
    if (prior.resetKey !== resetKey || foundIndex < 0) { setKey(rows[0] ? prSearchKey(rows[0]) : null); return; }
    if (prior.indexes === indexes || !scroller) return;
    const oldIndex = key ? prior.indexes.get(key) ?? -1 : -1;
    if (oldIndex >= 0) scroller.scrollTop = Math.max(0, scroller.scrollTop + (selectedIndex - oldIndex) * PR_SEARCH_ROW_HEIGHT);
    if (!focused) return;
    const frame = requestAnimationFrame(() => {
      if (document.activeElement !== document.body && !scroller.contains(document.activeElement)) return;
      scroller.querySelector<HTMLElement>('[role="row"][tabindex="0"]')?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [rows, indexes, resetKey, foundIndex, key, selectedIndex, scroller, focused]);
  function setSelectedIndex(value: number | ((index: number) => number)) {
    const next = typeof value === "function" ? value(selectedIndex) : value;
    setKey(rows[next] ? prSearchKey(rows[next]) : null);
  }
  return { selectedIndex, setSelectedIndex };
}
