import { useEffect, useState } from "react";

/**
 * False while `value` keeps changing within `quietMs` of its last change, and
 * for `quietMs` after the last of those. A single change stays settled, so one
 * step costs no delay; holding an arrow key does not count until it stops.
 */
export function useSettled(value: unknown, quietMs = 200): boolean {
  const [state, setState] = useState({ value, changedAt: -Infinity, settled: true });
  let current = state;
  if (!Object.is(state.value, value)) {
    const now = performance.now();
    current = { value, changedAt: now, settled: now - state.changedAt > quietMs };
    setState(current);
  }
  const { settled, changedAt } = current;
  useEffect(() => {
    if (settled) return;
    const timer = window.setTimeout(() => setState((now) => ({ ...now, settled: true })), quietMs);
    return () => window.clearTimeout(timer);
  }, [settled, changedAt, quietMs]);
  return settled;
}
