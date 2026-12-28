import { zoomOf } from "./diffWindow";
import { flushSync } from "react-dom";
import { settlePane } from "./paneSlack";
import { DIFF_JUMPED, type PendingDiffJump } from "./useDiffPosition";

export type DiffPageMove = "pageDown" | "pageUp" | "start" | "end";

/** Room for the scope bar or a file's heading, which lie over the top lines. */
const TOP_BAR = 32;

/** Where the lines in view start: below that bar once the page is scrolled. */
export function viewTop(pane: HTMLElement): number {
  return pane.getBoundingClientRect().top + (pane.scrollTop > 0 ? TOP_BAR * zoomOf(pane) : 0);
}

/** The move a key asks for. Space belongs to a focused button or link, as in the browser. */
export function diffPageMove(key: string, shift: boolean, ctrlOrMeta = false): DiffPageMove | null {
  if (ctrlOrMeta) {
    if (shift) return null;
    return key === "Home" ? "start" : key === "End" ? "end" : null;
  }
  if (key === " ") return shift ? "pageUp" : "pageDown";
  if (shift) return null;
  const moves: Record<string, DiffPageMove> = { PageDown: "pageDown", PageUp: "pageUp" };
  return moves[key] ?? null;
}

/** Page Down and the like: scrolls the diff, and moves the cursor to a line then in view, in another file if need be. */
export function pageDiff(
  pane: HTMLElement | null,
  move: DiffPageMove,
  openPath: string | undefined,
  moveCursor: (line: number) => void,
  jumpTo: (jump: PendingDiffJump) => void,
  /** Moves to a file without scrolling. */
  enter: (path: string) => void,
): void {
  const last = pane && move === "end" ? undrawnLastFile(pane) : null;
  const to = pane && scrollPage(pane, move);
  // Its lines, and with them the end of the page, are there only once it is drawn: the review goes on to it then.
  if (last) return jumpTo({ kind: "find", path: last, find: (lines) => (lines.length ? lines.length - 1 : null) });
  if (!to) return;
  if (to.line == null) { if (to.path !== openPath) enter(to.path); }
  else if (to.path && to.path !== openPath) jumpTo({ kind: "line", path: to.path, line: to.line, align: "nearest" });
  else moveCursor(to.line);
}

/** The last file of the page that shows all files, when it is open but its lines are still to be loaded or drawn. */
function undrawnLastFile(pane: HTMLElement): string | null {
  const section = [...pane.querySelectorAll<HTMLElement>("[data-diff-section]")].pop();
  const waiting = section?.querySelector("[data-diff-undrawn]") && !section.querySelector("[data-diff-line]");
  return waiting ? section?.dataset.diffSection ?? null : null;
}

/**
 * Scrolls by a page or to one of the ends and returns the line the cursor goes
 * to: the one at the same height in the view as before, or the
 * first (last) one when there is nothing more to scroll. Without a line in view
 * it is the file at the top, which can be a picture or rendered Markdown. `path` is set on the page that shows all files.
 */
function scrollPage(pane: HTMLElement, move: DiffPageMove): { path: string | null; line: number } | { path: string; line: null } | null {
  const view = pane.getBoundingClientRect();
  const cursorTop = pane.querySelector("[data-diff-cursor]")?.getBoundingClientRect().top ?? -Infinity;
  settlePane(pane);
  const before = pane.scrollTop;
  const page = Math.max(pane.clientHeight / 2, pane.clientHeight - 2 * TOP_BAR);
  const scrollTo = () => {
    pane.scrollTop = { start: 0, end: pane.scrollHeight, pageDown: before + page, pageUp: before - page }[move];
    // The browser reports the scroll only with the next frame; a long diff draws the lines there now.
    flushSync(() => pane.dispatchEvent(new Event("scroll")));
  };
  scrollTo();
  // Lines drawn for the first time can be taller than estimated.
  if (move === "end") scrollTo();
  pane.dispatchEvent(new Event(DIFF_JUMPED));

  const top = viewTop(pane);
  // Several files may share a page. Keep each line paired with its file,
  // measuring rows only in sections that intersect the viewport.
  const sections = [...pane.querySelectorAll<HTMLElement>("[data-diff-section]")];
  const rows = (sections.length ? sections : [pane]).flatMap((section) => {
    const bounds = section.getBoundingClientRect();
    if (bounds.bottom <= top || bounds.top >= view.bottom) return [];
    const path = section.dataset.diffSection ?? null;
    return [...section.querySelectorAll<HTMLElement>("[data-diff-line]")]
      .map((row) => ({ path, line: Number(row.dataset.diffLine), rect: row.getBoundingClientRect() }))
      .filter(({ rect }) => rect.top >= top && rect.bottom <= view.bottom);
  });
  if (rows.length === 0) {
    const path = sections.find((section) => section.getBoundingClientRect().bottom > top)?.dataset.diffSection;
    return path ? { path, line: null } : null;
  }
  const stuck = Math.abs(pane.scrollTop - before) < 1;
  if (move === "end" || (stuck && move === "pageDown")) return rows[rows.length - 1];
  if (move === "start" || stuck) return rows[0];
  const distance = (row: (typeof rows)[number]) => Math.abs(row.rect.top - cursorTop);
  return rows.reduce((best, row) => (distance(row) < distance(best) ? row : best));
}
