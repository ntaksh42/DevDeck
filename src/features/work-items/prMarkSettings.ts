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
  "Open comments",
] as const;

export type PrMark = (typeof PR_MARKS)[number];

const STORAGE_KEY = "azdodeck:hiddenPrMarks";
const CHANGED_EVENT = "azdodeck:pr-marks-changed";

/** The hidden marks are stored, so that a mark added later starts out visible. */
function read(): string {
  return window.localStorage.getItem(STORAGE_KEY) ?? "";
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useShownPrMarks() {
  const hidden = useSyncExternalStore(subscribe, read).split(",");
  return (mark: string) => !hidden.includes(mark);
}

export function togglePrMark(mark: PrMark) {
  const hidden = new Set(read().split(",").filter(Boolean));
  if (!hidden.delete(mark)) hidden.add(mark);
  window.localStorage.setItem(STORAGE_KEY, [...hidden].join(","));
  window.dispatchEvent(new Event(CHANGED_EVENT));
}
