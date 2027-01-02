import { useSyncExternalStore } from "react";

/** The marks a grid row can carry in front of its title; each can be turned off. */
export const PR_MARKS = [
  "CI failed",
  "Conflicts",
  "Changes requested",
  "In review",
  "Draft",
  "Approved",
  "Merged",
] as const;

export type PrMark = (typeof PR_MARKS)[number];

const STORAGE_KEY = "azdodeck:hiddenPrMarks";
const CHANGED_EVENT = "azdodeck:pr-marks-changed";

let cachedRaw: string | null = null;
let cachedHidden = new Set<string>();
let invalidationQueued = false;

function scheduleCacheClear() {
  if (invalidationQueued) return;
  invalidationQueued = true;
  queueMicrotask(() => {
    invalidationQueued = false;
    cachedRaw = null;
  });
}

function readRaw(): string {
  return window.localStorage.getItem(STORAGE_KEY) ?? "";
}

/**
 * Coalesces reads within the same microtask turn so rendering many grid rows
 * reads localStorage once instead of once per row, while direct external
 * writes (e.g. tests or extensions) are still picked up on the next turn.
 */
function read(): string {
  if (cachedRaw === null) {
    cachedRaw = readRaw();
    cachedHidden = new Set(cachedRaw.split(",").filter(Boolean));
    scheduleCacheClear();
  }
  return cachedRaw;
}

function refreshCache() {
  const next = readRaw();
  cachedRaw = next;
  cachedHidden = new Set(next.split(",").filter(Boolean));
  scheduleCacheClear();
}

function subscribe(onChange: () => void) {
  const handleChange = () => {
    refreshCache();
    onChange();
  };
  window.addEventListener(CHANGED_EVENT, handleChange);
  window.addEventListener("storage", handleChange);
  return () => {
    window.removeEventListener(CHANGED_EVENT, handleChange);
    window.removeEventListener("storage", handleChange);
  };
}

export function useShownPrMarks() {
  useSyncExternalStore(subscribe, read);
  const hidden = cachedHidden;
  return (mark: string) => !hidden.has(mark);
}

export function togglePrMark(mark: PrMark) {
  const hidden = new Set(read().split(",").filter(Boolean));
  if (!hidden.delete(mark)) hidden.add(mark);
  const next = [...hidden].join(",");
  window.localStorage.setItem(STORAGE_KEY, next);
  cachedRaw = next;
  cachedHidden = hidden;
  window.dispatchEvent(new Event(CHANGED_EVENT));
}
