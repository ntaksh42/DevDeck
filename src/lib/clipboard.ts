import { pushToast } from "./toast";

/**
 * Copies text to the clipboard safely across browser/desktop runtimes and
 * surfaces a consistent error toast if the Clipboard API is unavailable or
 * rejects.
 */
export async function copyTextWithFeedback(
  text: string,
  label = "value",
): Promise<boolean> {
  if (!navigator.clipboard?.writeText) {
    pushToast(`Could not copy ${label}: clipboard API is unavailable.`);
    return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    pushToast(`Could not copy ${label}: ${detail}`);
    return false;
  }
}
