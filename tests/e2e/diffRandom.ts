import type { Page } from "@playwright/test";

/** Numbers from 0 to 1 that are the same for the same seed (mulberry32). */
export function randomFrom(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

// Actions are plain words without spaces, so a failed run can be given back as one line.
const MOVES = ["ArrowDown", "ArrowDown", "ArrowUp", "n", "p", "Shift+N", "Shift+P", "PageDown", "PageUp", "Space", "Control+Home", "Control+End",
  "j", "k", "Shift+ArrowDown", "Shift+ArrowUp", "ArrowRight", "Shift+ArrowRight", "Alt+ArrowLeft", "Alt+ArrowRight", "Home", "End"];
const VIEWS = ["d", "f", "w", "a", "z", "q", "g", "e", "Shift+E", "Control+b", "Control+=", "Control+0", "size:900x600", "size:1280x720"];
const COMMENTS = ["c", "c", "Shift+C", "r", "Shift+R", "v", "Shift+V", "b"];
const PANELS = ["h", "x", "Shift+B", "Shift+M", "F12", "Shift+F12", "Alt+o", "/", "Control+p", "Control+m", "Control+f", "Control+Shift+F", "Shift+S", "Escape"];
const GROUPS = [MOVES, MOVES, VIEWS, COMMENTS, PANELS];

export type Place = "text" | "submit" | "diff" | "other";

/** Where the next key goes: a text box, the dialog that votes on the pull request, the diff, or something else such as a side panel. */
export function placeOf(page: Page): Promise<Place> {
  return page.evaluate(() => {
    if ([...document.querySelectorAll("[role=dialog]")].some((dialog) => !dialog.matches("[data-diff-review]") && /submit/i.test(dialog.getAttribute("aria-label") ?? dialog.textContent ?? ""))) return "submit";
    const focus = document.activeElement;
    if (focus?.matches("input:not([type=checkbox]),textarea,[contenteditable=true]")) return "text";
    return focus?.matches("[data-diff-review]") || focus?.closest("[data-diff-scroll],[data-diff-file]") ? "diff" : "other";
  });
}

export function pickAction(random: () => number, place: Place, last: string | undefined): string {
  const from = (list: string[]) => list[Math.floor(random() * list.length)];
  // A vote can lead to the next pull request, so that dialog is only opened and closed.
  if (place === "submit") return "Escape";
  const kind = random();
  if (kind < 0.12) return `wheel:${from(["-3000", "-400", "400", "3000"])}`;
  if (kind < 0.18) return `line:${random().toFixed(2)}`;
  if (kind < 0.22) return `file:${random().toFixed(2)}`;
  if (place === "text") return from(["type:line", "type:new", "Enter", "Control+Enter", "Escape", "Escape"]);
  const action = from(GROUPS[Math.floor(random() * GROUPS.length)]);
  // Esc twice in a row leaves the review.
  return action === "Escape" && last === "Escape" ? "ArrowDown" : action;
}

export async function runAction(page: Page, action: string) {
  const [kind, value] = action.split(/:(.+)/);
  if (kind === "type") return page.keyboard.type(value);
  if (kind === "size") {
    const [width, height] = value.split("x").map(Number);
    return page.setViewportSize({ width, height });
  }
  if (kind === "wheel" || kind === "line" || kind === "file") {
    // The mouse goes only where nothing covers the target, as a reader's would.
    const point = await page.evaluate(([kind, share]) => {
      const pane = document.querySelector("[data-diff-scroll]");
      const targets = kind === "wheel" ? (pane ? [pane] : [])
        : [...(kind === "line" ? pane?.querySelectorAll("[data-diff-line]") ?? [] : document.querySelectorAll("[data-diff-file]"))];
      const open = targets.flatMap((target) => {
        const box = target.getBoundingClientRect();
        const x = box.left + Math.min(120, box.width / 2);
        const y = box.top + box.height / 2;
        const hit = document.elementFromPoint(x, y);
        return hit && target.contains(hit) ? [{ x, y }] : [];
      });
      return open[Math.floor(share * open.length)] ?? null;
    }, [kind, kind === "wheel" ? 0 : Number(value)] as const);
    if (!point) return;
    if (kind !== "wheel") return page.mouse.click(point.x, point.y);
    await page.mouse.move(point.x, point.y);
    await page.mouse.wheel(0, Number(value));
    // The browser scrolls on for a while; a key pressed meanwhile would be judged by where that ends.
    return page.evaluate(async () => {
      const pane = document.querySelector("[data-diff-scroll]");
      for (let still = 0, last = NaN; pane && still < 10;) {
        await new Promise(requestAnimationFrame);
        still = pane.scrollTop === last ? still + 1 : 0;
        last = pane.scrollTop;
      }
    });
  }
  return page.keyboard.press(action);
}

/** After these the line under the cursor has to be in view. N and P stay where they are after the last change. */
export const movesCursor = (action: string) => /^(Shift\+)?Arrow(Up|Down)$/.test(action);

/** What is wrong with the screen now; empty once it has settled as it should. */
export function problemsNow(page: Page, cursorInView: boolean): Promise<string[]> {
  return page.evaluate((cursorInView) => {
    const problems: string[] = [];
    const review = document.querySelector<HTMLElement>("[data-diff-review]");
    if (!review) return ["The review is gone"];
    const focus = document.activeElement;
    if (!focus?.closest("[data-diff-review],[role=dialog]")) problems.push(`Focus is outside the review: ${focus?.outerHTML.slice(0, focus === document.body ? 5 : 200) ?? "nothing"}`);
    const composers = review.querySelectorAll("[data-diff-composer]").length;
    if (composers > 1) problems.push(`${composers} comment boxes are open`);
    const pane = review.querySelector<HTMLElement>("[data-diff-scroll]");
    if (!pane || getComputedStyle(pane).visibility === "hidden") return problems;
    const view = pane.getBoundingClientRect();
    let blank = 0;
    for (let y = view.top + 2; y < view.bottom - 20; y += 16) {
      const hit = document.elementFromPoint(view.left + 150, y) as HTMLElement | null;
      if (!hit || !pane.contains(hit)) continue; // Something open above the diff.
      if (hit.textContent === "Loading…" || (hit.ariaHidden === "true" && hit.style.height)) blank += 1;
    }
    if (blank) problems.push(`${blank} points of the diff are blank or loading`);
    const cursors = [...pane.querySelectorAll("[data-diff-cursor]")];
    if (cursorInView && pane.querySelector("[data-diff-line]") && !cursors.some((row) => {
      const box = row.getBoundingClientRect();
      return box.bottom > view.top && box.top < view.bottom;
    })) problems.push(cursors.length ? "The cursor line is out of view" : "The cursor line is not drawn");
    return problems;
  }, cursorInView);
}
