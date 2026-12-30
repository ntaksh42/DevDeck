import type { KeyboardEvent } from "react";
import { keepInView } from "@/lib/scrollPlace";
import { readStoredString } from "@/lib/storage";

export type SortDirection = "asc" | "desc";

/**
 * True while an IME is composing (e.g. Japanese conversion). Enter / Escape /
 * Tab pressed then belong to the IME (confirm or cancel the conversion), so
 * handlers must ignore them instead of submitting, selecting or blurring.
 * Accepts both React synthetic and native keyboard events; Chromium reports
 * `key === "Process"` for keys swallowed by the IME.
 */
export function isImeComposing(event: {
  key: string;
  isComposing?: boolean;
  keyCode?: number;
  nativeEvent?: { isComposing?: boolean; keyCode?: number };
}): boolean {
  return Boolean(event.nativeEvent?.isComposing ?? event.isComposing) || event.key === "Process" || (event.nativeEvent?.keyCode ?? event.keyCode) === 229;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function storedNumber(key: string, fallback: number, min: number, max: number): number {
  const value = readStoredString(key);
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return clamp(parsed, min, max);
}

export function storedNumbers(
  key: string,
  fallback: number[],
  mins: number[],
  maxs: number[],
): number[] {
  const value = readStoredString(key);
  if (!value) return [...fallback];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed) || parsed.length !== fallback.length) return [...fallback];
    return fallback.map((defaultValue, index) => {
      const parsedValue = Number(parsed[index]);
      if (!Number.isFinite(parsedValue)) return defaultValue;
      return clamp(parsedValue, mins[index], maxs[index]);
    });
  } catch {
    return [...fallback];
  }
}

export function gridColumnTemplate(
  widths: number[],
  flexibleIndex: number,
  prefixColumns: string[] = [],
): string {
  const columns = widths.map((width, index) =>
    index === flexibleIndex ? `minmax(${width}px, 1fr)` : `${width}px`,
  );
  return [...prefixColumns, ...columns].join(" ");
}

/**
 * Total intrinsic width (px) of a grid's columns including fixed prefix/suffix
 * tracks and the gaps between them. Applied as the row wrapper's `min-width`
 * so the table can grow past the viewport (with horizontal scroll) instead of
 * being locked to the container — which is what makes the flexible column
 * actually resizable.
 */
export function gridColumnsMinWidth(
  widths: number[],
  prefixColumns: string[] = [],
  suffixColumns: string[] = [],
  gap = 8,
): number {
  const fixed = [...prefixColumns, ...suffixColumns].reduce(
    (sum, track) => sum + (parseFloat(track) || 0),
    0,
  );
  const flexible = widths.reduce((sum, width) => sum + width, 0);
  const trackCount = prefixColumns.length + widths.length + suffixColumns.length;
  return fixed + flexible + Math.max(0, trackCount - 1) * gap;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  const element = target instanceof HTMLElement ? target : null;
  return !!element?.closest("input, textarea, select, [contenteditable='true']");
}

/**
 * Escape moves focus out of a search/filter input. Pass `onClear` for live
 * filters so Escape also resets the filter text; omit it for submitted search
 * queries where the typed text should survive the focus-out. After the blur,
 * focus goes to the screen's results grid (its selected row), or to the grid's
 * placeholder pane while there are no results yet, so row navigation and the
 * "/" shortcut keep working instead of focus being stranded on <body>.
 */
export function handleSearchInputEscape(
  event: KeyboardEvent<HTMLInputElement>,
  onClear?: () => void,
): void {
  if (event.key !== "Escape") return;
  event.preventDefault();
  onClear?.();
  event.currentTarget.blur();
  if (!focusPrimaryGrid()) {
    document.querySelector<HTMLElement>("[data-grid-focus-fallback='true']")?.focus();
  }
}

/**
 * True when the user has selected text inside the element a key event targets
 * (e.g. a sentence in a preview pane). The grids' Ctrl+C "Copy as Grid"
 * handlers also receive keys that bubble up from their preview panes; they
 * check this first so Ctrl+C copies the selected text as usual.
 */
export function hasTextSelectionWithin(target: EventTarget | null): boolean {
  if (!(target instanceof Node)) return false;
  const selection = window.getSelection?.();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;
  return !!selection.anchorNode && target.contains(selection.anchorNode);
}

/** Set while a key waits for its target; a later request replaces it. */
let stopWaiting: (() => void) | null = null;

/**
 * Runs `action` on the next frame, and again on later ones while it returns
 * false: a panel just opened can take several frames to mount or to load.
 * Ends when the user presses something else, so the focus is never taken back.
 */
function runWhenMounted(action: () => unknown): void {
  stopWaiting?.();
  const deadline = performance.now() + 3000;
  const stop = () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("keydown", stop, true);
    window.removeEventListener("pointerdown", stop, true);
    if (stopWaiting === stop) stopWaiting = null;
  };
  const attempt = () => {
    // The action can start a wait of its own, which replaces this one.
    if (action() !== false || performance.now() > deadline) stop();
    else if (stopWaiting === stop) frame = requestAnimationFrame(attempt);
  };
  let frame = requestAnimationFrame(attempt);
  stopWaiting = stop;
  window.addEventListener("keydown", stop, true);
  window.addEventListener("pointerdown", stop, true);
}

/** Shows the panel, then runs `focus`, again while it returns false. Dockview mounts an inactive tab's content after activation. */
export function revealCommentPanel(id: "review" | "preview", focus: () => unknown): boolean {
  if (!revealPane(id)) return false;
  runWhenMounted(focus);
  return true;
}

export function revealExpandedComment(container: HTMLElement) {
  requestAnimationFrame(() => {
    if (!container.contains(document.activeElement)) return;
    const reveal = () => container.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    reveal();
    // Code snippets of the threads above can still be loading and push the box out of view.
    const content = container.closest("[data-primary-preview]")?.firstElementChild;
    if (content) keepInView(content, () => container.contains(document.activeElement), reveal);
  });
}

/** `root` limits the lookup to one preview; a docked one is revealed first otherwise. */
export function focusWorkItemCommentInput(root?: ParentNode): boolean {
  if (!root && revealCommentPanel("preview", () => focusWorkItemCommentInput())) return true;
  const textarea = (root ?? document).querySelector<HTMLTextAreaElement>(
    "[data-work-item-comment-input='true']",
  );
  if (!textarea) return false;
  textarea.focus();
  textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  return true;
}

/** Sent to the closed comments of a PR preview to open them. */
export const OPEN_PR_COMMENTS_EVENT = "devdeck:open-pr-comments";

/** Opens the PR preview's comments, then runs `focus` once they are on screen. */
export function openPrComments(focus: () => unknown): boolean {
  const closed = document.querySelector<HTMLElement>("[data-pr-comments][hidden]");
  if (!closed) return false;
  closed.dispatchEvent(new Event(OPEN_PR_COMMENTS_EVENT));
  runWhenMounted(focus);
  return true;
}

export function focusPullRequestCommentInput(): boolean {
  if (revealCommentPanel("review", focusPullRequestCommentInput)) return true;
  if (openPrComments(focusPullRequestCommentInput)) return true;
  const composer = document.querySelector<HTMLElement>("[data-pr-comment-composer='true']");
  const input = composer?.querySelector<HTMLTextAreaElement>("textarea");
  if (input) {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    return true;
  }
  const expand = composer?.querySelector<HTMLButtonElement>("button");
  if (!expand) return false;
  expand.click();
  return true;
}

/** Follow the reply while asynchronously loaded snippets change its position. */
function focusThreadReply(thread: HTMLElement) {
  const target = thread.querySelector<HTMLElement>(
    "[data-thread-reply='true'], [data-thread-reply-area='true'] textarea",
  );
  if (!target) return;
  target.focus({ preventScroll: true });
  const reveal = () => target.scrollIntoView({ block: "center", inline: "nearest" });
  reveal();
  if (thread.parentElement) keepInView(thread.parentElement, () => document.activeElement === target, reveal);
}

export function focusNextPullRequestThreadReply(): boolean {
  if (revealCommentPanel("review", focusNextPullRequestThreadReply)) return true;
  if (openPrComments(focusNextPullRequestThreadReply)) return true;
  const threads = [...document.querySelectorAll<HTMLElement>("[data-unresolved-thread]")]
    .filter((thread) => thread.getClientRects().length > 0);
  const current = threads.findIndex((thread) => thread.contains(document.activeElement));
  // A long list draws its comments a step at a time: go on to those not drawn yet before starting over.
  const more = current === threads.length - 1
    ? [...document.querySelectorAll<HTMLElement>("[data-step-list-more]")].find((button) => button.getClientRects().length > 0)
    : undefined;
  if (more) {
    more.click();
    requestAnimationFrame(focusNextPullRequestThreadReply);
    return true;
  }
  if (!threads.length) return false;
  const next = threads[(current + 1) % threads.length];
  const expand = next.querySelector<HTMLButtonElement>('[data-thread-toggle][aria-expanded="false"]');
  if (expand) {
    expand.click();
    requestAnimationFrame(() => focusThreadReply(next));
  } else {
    focusThreadReply(next);
  }
  return true;
}

export function focusPrimaryGrid(
  grid = document.querySelector<HTMLElement>("[data-primary-grid='true']"),
): boolean {
  if (!grid) return false;
  const selectedRow = grid.querySelector<HTMLElement>("[role='row'][aria-selected='true'], [role='option'][aria-selected='true']");
  const focusTarget =
    selectedRow ?? grid.querySelector<HTMLElement>("[tabindex='0']") ?? grid;
  focusTarget.focus();
  return true;
}

// True when some part of the element is actually on screen: it has a box and
// is not clipped away by an overflow-hiding ancestor (e.g. a collapsed dock
// group) or by the viewport.
function isOnScreen(element: HTMLElement): boolean {
  const box = element.getBoundingClientRect();
  let left = Math.max(box.left, 0);
  let top = Math.max(box.top, 0);
  let right = Math.min(box.right, window.innerWidth);
  let bottom = Math.min(box.bottom, window.innerHeight);
  for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
    const style = getComputedStyle(ancestor);
    if (style.overflowX === "visible" && style.overflowY === "visible") continue;
    const clip = ancestor.getBoundingClientRect();
    left = Math.max(left, clip.left);
    top = Math.max(top, clip.top);
    right = Math.min(right, clip.right);
    bottom = Math.min(bottom, clip.bottom);
  }
  return right > left && bottom > top && getComputedStyle(element).visibility !== "hidden";
}

/** Opens a docked pane that is folded or behind another tab. False when it was already showing. */
export function revealPane(id: string): boolean {
  return !window.dispatchEvent(new CustomEvent("azdodeck:reveal-panel", { detail: id, cancelable: true }));
}

export function focusPrimaryPreview(): boolean {
  const selector = "[data-primary-preview='true']";
  // The view's own preview comes first even when the user hid it: open it.
  for (const id of ["review", "preview", "conversation"]) {
    const hidden = document.querySelector<HTMLElement>(`[inert] [data-focus-pane="${id}"] ${selector}`);
    if (!hidden || !revealPane(id)) continue;
    hidden.focus();
    return true;
  }
  // Stacked dock groups can keep a collapsed preview earlier in the DOM than
  // the one the user sees, so prefer the first preview that is on screen.
  const previews = Array.from(document.querySelectorAll<HTMLElement>(selector));
  const preview = previews.find(isOnScreen) ?? previews[0];
  if (!preview) return false;
  preview.focus();
  return true;
}

// Focuses the active view's main filter/search input (shared by Ctrl+F and the
// per-grid "/" shortcut so they target the same field everywhere).
export function selectedFindText(): string {
  const active = document.activeElement;
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
    if (active.type === "password") return "";
    return active.value.slice(active.selectionStart ?? 0, active.selectionEnd ?? 0).trim();
  }
  return window.getSelection()?.toString().trim() ?? "";
}

function fillFilter(input: HTMLInputElement, text: string) {
  // Notify controlled filters just like typed input.
  input.setRangeText(text, 0, input.value.length, "select");
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export function focusFilterInput(text = ""): boolean {
  // A view whose filter is folded away until needed exposes a reveal control
  // instead of an always-present input; activating it opens and focuses it.
  const reveal = document.querySelector<HTMLElement>("[data-filter-reveal='true']");
  if (reveal) {
    reveal.click();
    if (text) {
      // Wait for the folded filter to mount and focus.
      requestAnimationFrame(() => {
        const input = document.activeElement;
        if (input instanceof HTMLInputElement && input.closest("[data-filter-reveal='true']")) {
          fillFilter(input, text);
        }
      });
    }
    return true;
  }
  const input = document.querySelector<HTMLInputElement>(
    [
      "[data-filter-input='true']",
      "input[aria-label='Filter']",
      "input[type='search']",
      "input[placeholder*='Filter']",
      "input[placeholder*='Search']",
    ].join(","),
  );
  if (!input || input.disabled || input.hidden) return false;
  input.focus();
  if (text && input.matches("[data-filter-input='true'], [aria-label='Filter'], [type='search'], [placeholder*='Filter']")) {
    fillFilter(input, text);
  }
  input.select();
  return true;
}

export function focusViewsPanel(): boolean {
  const panel = document.querySelector<HTMLElement>("[data-views-panel='true']");
  if (!panel) return false;
  const firstButton = panel.querySelector<HTMLElement>("button[role='option']");
  if (firstButton) {
    firstButton.focus();
    return true;
  }
  panel.focus();
  return true;
}

export function splitSearchTerms(value: string): string[] {
  return value.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

export function matchesAllSearchTerms(
  terms: string[],
  values: Array<string | number | null | undefined>,
): boolean {
  if (terms.length === 0) return true;
  const haystack = values
    .filter((value) => value !== null && value !== undefined)
    .join(" ")
    .toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

// Builds a "[text](url)" Markdown link for the "copy as Markdown link" actions
// (PRs, work items, commits). Strips `[`/`]` from the text so it can't break
// out of the link syntax.
export function markdownLink(text: string, url: string): string {
  return `[${text.replace(/[[\]]/g, "")}](${url})`;
}

const dateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export function formatDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return dateTimeFormatter.format(date);
}

export function formatRelativeDate(isoString: string): string {
  const now = Date.now();
  const then = new Date(isoString).getTime();
  if (!Number.isFinite(then)) return "—";
  const diffMs = now - then;
  // A timestamp ahead of the local clock (clock skew between the service and
  // this machine) would otherwise floor to a negative minute count and fall
  // into the "just now" branch of every later comparison. Say "just now"
  // deliberately rather than by accident, and never render a negative age.
  if (diffMs < 0) return "just now";
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return mins <= 1 ? "just now" : `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}
