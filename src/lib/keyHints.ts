import { useSyncExternalStore } from "react";

/** Whether the key hint bars are shown; one setting for the app and the diff review. */
export const KEY_HINTS_STORAGE_KEY = "azdodeck:keyHints";
const OLD_DIFF_PREFS_KEY = "prDiffReviewPrefs";

const listeners = new Set<() => void>();

/** The diff review kept this in its own preferences before the bar was app wide. */
function fromDiffPrefs(): boolean | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(OLD_DIFF_PREFS_KEY) ?? "null") as { keyHints?: unknown } | null;
    return typeof parsed?.keyHints === "boolean" ? parsed.keyHints : null;
  } catch {
    return null;
  }
}

export function loadKeyHintsEnabled(): boolean {
  const raw = window.localStorage.getItem(KEY_HINTS_STORAGE_KEY);
  if (raw !== null) return raw !== "false";
  const old = fromDiffPrefs();
  if (old === null) return true;
  // Kept under the new key, as the next save of the diff preferences drops the old field.
  window.localStorage.setItem(KEY_HINTS_STORAGE_KEY, String(old));
  return old;
}

export function toggleKeyHints(): void {
  window.localStorage.setItem(KEY_HINTS_STORAGE_KEY, String(!loadKeyHintsEnabled()));
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function useKeyHintsEnabled(): boolean {
  return useSyncExternalStore(subscribe, loadKeyHintsEnabled);
}
