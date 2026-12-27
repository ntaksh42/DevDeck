import { expect, test } from "@playwright/test";
import { openBigDiff } from "./diffScroll";

test.describe.configure({ timeout: 60_000 });

for (const allFiles of [false, true]) {
  test(`the view comes to rest although a row above it changes its height with every scroll (all files: ${allFiles})`, async ({ page }) => {
    const { pane } = await openBigDiff(page, { files: [3000, 300], prefs: { split: true, allFiles } });
    await pane.evaluate((el) => { el.scrollTop = 8000; });
    await page.waitForTimeout(600);
    // Making up for the height scrolls, which changes the height again: without an end, this goes on for good.
    await pane.evaluate((el) => {
      const seen = window as unknown as { swings: number };
      seen.swings = 0;
      let tall = false;
      el.addEventListener("scroll", () => {
        const row = [...el.querySelectorAll<HTMLElement>("[data-window-row]")].filter((r) => r.getBoundingClientRect().bottom < el.getBoundingClientRect().top - 200).pop();
        if (!row) return;
        tall = !tall;
        seen.swings += 1;
        const code = el.querySelector<HTMLElement>("[data-swing]") ?? row;
        code.dataset.swing = "";
        code.style.paddingBottom = tall ? "40px" : "0px";
      });
    });
    await pane.hover();
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(5000);
    const swings = () => page.evaluate(() => (window as unknown as { swings: number }).swings);
    const before = await swings();
    expect(before).toBeGreaterThan(0);
    await page.waitForTimeout(1500);
    expect(await swings()).toBe(before);
    // The wheel still works afterwards.
    const from = await pane.evaluate((el) => el.scrollTop);
    await page.mouse.wheel(0, 480);
    await expect.poll(() => pane.evaluate((el) => el.scrollTop)).toBeGreaterThan(from + 300);
  });
}
