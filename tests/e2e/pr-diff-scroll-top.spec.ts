import { expect, test } from "@playwright/test";
import { openBigDiff } from "./diffScroll";

test.describe.configure({ timeout: 60_000 });

for (const allFiles of [false, true]) {
  test(`a long way up to the first line is never pulled at while the view moves (all files: ${allFiles})`, async ({ page }) => {
    const { pane } = await openBigDiff(page, { files: [3000], longEvery: 3, prefs: { split: true, wrapLines: true, allFiles } });
    await pane.evaluate((el) => { el.scrollTop = 24_000; });
    await page.waitForTimeout(600);
    const seen = await pane.evaluate(async (el) => {
      const own = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
      const top = () => own.get!.call(el) as number;
      const writes: { from: number; to: number }[] = [];
      Object.defineProperty(el, "scrollTop", { configurable: true, get: top, set(to: number) { writes.push({ from: top(), to }); own.set!.call(el, to); } });
      const row = () => {
        const view = el.getBoundingClientRect();
        const line = [...el.querySelectorAll<HTMLElement>("[data-window-row]")].find((r) => r.getBoundingClientRect().bottom > view.top + 40);
        return Number(line?.dataset.windowRow);
      };
      const rows = [row()];
      let blank = 0;
      // One long gesture: nothing says that the scrolling is over until the first line is reached.
      const hold = (event: Event) => event.stopImmediatePropagation();
      window.addEventListener("scrollend", hold, true);
      for (let i = 0; i < 800 && (rows[rows.length - 1] > 0 || top() > 0); i += 1) {
        own.set!.call(el, top() - 160);
        await new Promise(requestAnimationFrame);
        rows.push(row());
        const view = el.getBoundingClientRect();
        if (!document.elementFromPoint(view.left + 150, view.top + 60)?.closest("[data-window-row], [data-diff-section]")) blank += 1;
      }
      window.removeEventListener("scrollend", hold, true);
      delete (el as { scrollTop?: number }).scrollTop;
      return { writes, rows, blank, jumps: rows.slice(1).map((r, i) => rows[i] - r) };
    });
    expect(seen.rows[seen.rows.length - 1]).toBe(0);
    expect(Math.min(...seen.jumps), "rows that came back").toBeGreaterThanOrEqual(0);
    expect(Math.max(...seen.jumps), "rows passed in one step").toBeLessThan(30);
    expect(seen.blank).toBe(0);
    // Only where the view had come to a stop at the start.
    expect(seen.writes.length).toBeGreaterThan(0);
    expect(seen.writes.filter(({ from }) => from > 0)).toEqual([]);
  });
}

for (const allFiles of [false, true]) {
  test(`the page still ends at its first line when something above got shorter on the way (all files: ${allFiles})`, async ({ page }) => {
    const { pane } = await openBigDiff(page, { files: [3000], prefs: { split: true, allFiles } });
    const seen = await pane.evaluate(async (el) => {
      const frame = () => new Promise(requestAnimationFrame);
      const first = el.querySelector<HTMLElement>('[data-window-row="3"]')!;
      first.style.paddingBottom = "600px";
      await frame();
      el.scrollTop = 1200; // Near enough for the row above to stay drawn.
      await new Promise((done) => setTimeout(done, 600));
      const slack = () => parseFloat(el.querySelector<HTMLElement>("[data-diff-slack]")!.style.marginTop || "0");
      const hold = (event: Event) => event.stopImmediatePropagation();
      window.addEventListener("scrollend", hold, true);
      el.scrollTop -= 60;
      await frame();
      first.style.paddingBottom = "";
      await frame();
      const given = slack();
      let gap = 0;
      const tops: number[] = [];
      for (let i = 0; i < 40; i += 1) {
        el.scrollTop -= 60;
        await frame();
        const spacer = el.querySelector<HTMLElement>("[data-diff-slack]")!;
        gap = Math.max(gap, spacer.nextElementSibling!.getBoundingClientRect().top - el.getBoundingClientRect().top);
        tops.push(el.scrollTop);
      }
      window.removeEventListener("scrollend", hold, true);
      return { given, gap, end: tops[tops.length - 1], left: slack() };
    });
    expect(seen.given).toBeGreaterThan(500);
    expect(seen.gap).toBeLessThanOrEqual(1);
    expect([seen.end, seen.left]).toEqual([0, 0]);
    await expect(pane.locator('[data-window-row="0"]').first()).toBeInViewport();
  });
}

for (const [allFiles, start] of [[false, 24_000], [true, 24_000]] as const) {
  test(`the scroll bar dragged to its start shows the first line (all files: ${allFiles}, from ${start})`, async ({ page }) => {
    const { pane } = await openBigDiff(page, { files: [3000], longEvery: 3, prefs: { split: true, wrapLines: true, allFiles } });
    await pane.evaluate((el, start) => { el.scrollTop = start; }, start);
    await page.waitForTimeout(600);
    const given = await pane.evaluate(async (el) => {
      const frame = () => new Promise(requestAnimationFrame);
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, buttons: 1 }));
      const slack = () => parseFloat(el.querySelector<HTMLElement>("[data-diff-slack]")!.style.marginTop || "0");
      let given = 0;
      while (el.scrollTop > 0) {
        given = Math.min(given, slack());
        el.scrollTop -= 160;
        await frame();
      }
      await frame();
      return given;
    });
    expect(given).toBeLessThan(-100);
    const first = pane.locator('[data-window-row="0"]').first();
    await expect(first).toBeInViewport();
    await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointerup")));
    await page.waitForTimeout(600);
    await expect(first).toBeInViewport();
    expect(await pane.evaluate((el) => el.scrollTop)).toBe(0);
  });
}
