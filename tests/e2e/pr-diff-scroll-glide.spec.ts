import { expect, test, type Locator } from "@playwright/test";
import { openBigDiff } from "./diffScroll";

test.describe.configure({ timeout: 60_000 });

/**
 * Glides like the wheel does and reports what pulls against it: `scrollTop`
 * set by the app, and frames in which the lines went the other way.
 */
function glide(pane: Locator, by: number, times: number) {
  return pane.evaluate(async (el, { by, times }) => {
    const own = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
    const writes: number[] = [];
    let backwards = 0;
    let frames = 0;
    Object.defineProperty(el, "scrollTop", { configurable: true, get: () => own.get!.call(el), set(to: number) { writes.push(to - own.get!.call(el)); own.set!.call(el, to); } });
    let before = new Map<Element, number>();
    let on = true;
    const look = () => {
      const view = el.getBoundingClientRect();
      const now = new Map<Element, number>();
      for (const row of el.querySelectorAll("[data-diff-line]")) {
        const box = row.getBoundingClientRect();
        if (box.bottom > view.top && box.top < view.bottom) now.set(row, box.top);
      }
      const same = [...now].find(([row]) => before.has(row));
      const moved = same ? same[1] - before.get(same[0])! : 0;
      if (moved) frames += 1;
      if (moved * by > 0 && Math.abs(moved) > 1) backwards += 1;
      before = now;
      if (on) requestAnimationFrame(look);
    };
    look();
    let to = own.get!.call(el);
    for (let i = 0; i < times; i += 1) {
      el.scrollTo({ top: to += by, behavior: "smooth" });
      await new Promise((done) => setTimeout(done, 30));
    }
    const during = writes.length;
    await new Promise((done) => setTimeout(done, 1000));
    on = false;
    delete (el as { scrollTop?: number }).scrollTop;
    return { during, writes: writes.length, backwards, frames };
  }, { by, times });
}

for (const [name, longEvery, prefs] of [
  ["wrapped lines", 3, { wrapLines: true }],
  ["wrapped lines on the page of all files", 3, { wrapLines: true, allFiles: true }],
  ["a code size of its own", 0, { codeFontSize: 13, codeLineHeight: 1.45 }],
] as const) {
  test(`gliding up over lines not drawn before never pulls the view back (${name})`, async ({ page }) => {
    const { pane } = await openBigDiff(page, { files: [6000, 3000], longEvery, prefs: { split: true, ...prefs } });
    await pane.evaluate((el) => { el.scrollTop = el.scrollHeight / 3; });
    await page.waitForTimeout(800);
    const up = await glide(pane, -120, 60);
    expect(up.frames).toBeGreaterThan(20);
    expect(up.backwards).toBe(0);
    expect(up.during).toBe(0);
    // At rest `scrollTop` has caught up, and the start of the page is still reached.
    await expect(pane.locator("[data-diff-slack]")).toHaveCSS("margin-top", "0px");
    await pane.evaluate((el) => { el.scrollTop = 0; });
    await expect.poll(() => pane.evaluate((el) => el.scrollTop)).toBe(0);
    await expect(pane.locator('[data-window-row="0"]').first()).toBeInViewport();
  });
}
