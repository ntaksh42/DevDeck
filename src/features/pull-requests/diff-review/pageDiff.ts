import { flushSync } from "react-dom";
import { DIFF_JUMPED, fileSection, type PendingDiffJump } from "./useDiffPosition";

export type DiffPageMove = "pageDown" | "pageUp" | "start" | "end";

/** Room for the scope bar or a file's heading, which lie over the top lines. */
const TOP_BAR = 32;

/** The move a key asks for. Space belongs to a focused button or link, as in the browser. */
export function diffPageMove(key: string, shift: boolean): DiffPageMove | null {
  if (key === " ") return shift ? "pageUp" : "pageDown";
  if (shift) return null;
  const moves: Record<string, DiffPageMove> = { PageDown: "pageDown", PageUp: "pageUp", Home: "start", End: "end" };
  return moves[key] ?? null;
}

/** Page Down and the like: scrolls the diff, and moves the cursor to a line then in view, in another file if need be. */
export function pageDiff(
  pane: HTMLElement | null,
  move: DiffPageMove,
  openPath: string | undefined,
  moveCursor: (line: number) => void,
  jumpTo: (jump: PendingDiffJump) => void,
): void {
  const to = pane && scrollPage(pane, move);
  if (!to) return;
  if (to.path && to.path !== openPath) jumpTo({ kind: "line", path: to.path, line: to.line, align: "nearest" });
  else moveCursor(to.line);
}

/**
 * Scrolls by a page or to one of the ends and returns the line the cursor goes
 * to: the one at the same height in the view as before, or the
 * first (last) one when there is nothing more to scroll. Null when no line of
 * code is in view. `path` is set on the page that shows all files.
 */
function scrollPage(pane: HTMLElement, move: DiffPageMove): { path: string | null; line: number } | null {
  const view = pane.getBoundingClientRect();
  const cursorTop = pane.querySelector("[data-diff-cursor]")?.getBoundingClientRect().top ?? -Infinity;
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

  const top = view.top + TOP_BAR;
  const section = [...pane.querySelectorAll<HTMLElement>("[data-diff-section]")].find((el) => el.getBoundingClientRect().bottom > top + 8);
  const path = section?.dataset.diffSection ?? null;
  const rows = [...(fileSection(pane, path ?? undefined) ?? pane).querySelectorAll<HTMLElement>("[data-diff-line]")]
    .map((row) => ({ line: Number(row.dataset.diffLine), rect: row.getBoundingClientRect() }))
    .filter(({ rect }) => rect.top >= (pane.scrollTop > 0 ? top : view.top) && rect.bottom <= view.bottom);
  if (rows.length === 0) return null;
  const stuck = Math.abs(pane.scrollTop - before) < 1;
  if (move === "end" || (stuck && move === "pageDown")) return { path, line: rows[rows.length - 1].line };
  if (move === "start" || stuck) return { path, line: rows[0].line };
  const distance = (row: (typeof rows)[number]) => Math.abs(row.rect.top - cursorTop);
  return { path, line: rows.reduce((best, row) => (distance(row) < distance(best) ? row : best)).line };
}
