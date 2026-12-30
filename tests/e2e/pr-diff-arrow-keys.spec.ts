import { expect, test, type Locator } from "@playwright/test";
import { bigFile, openBigDiff } from "./diffScroll";

const cursorIn = (pane: Locator, file: number) => pane.locator(`[data-diff-section="${bigFile(file)}"] [data-diff-cursor]`).last();
const place = (pane: Locator) => pane.evaluate((el) => el.scrollTop);

for (const split of [false, true]) {
  test(`up and down go on into the next file on the page of all files (split: ${split})`, async ({ page }) => {
    const { pane } = await openBigDiff(page, { files: [60, 400, 60], delay: [0, 600, 0], prefs: { split, allFiles: true } });
    await expect(cursorIn(pane, 0)).toContainText("0:20");
    // Lines 0 to 16 and 24 to 59 of the file are folded.
    // The cursor waits at the last one until the next file has loaded.
    await expect(async () => {
      if (!(await cursorIn(pane, 1).count())) await page.keyboard.press("ArrowDown");
      expect(await cursorIn(pane, 1).count()).toBeGreaterThan(0);
    }).toPass({ intervals: [50], timeout: 20_000 });
    await expect(cursorIn(pane, 1)).toContainText("1:17");
    await expect(cursorIn(pane, 1)).toBeInViewport({ ratio: 0.98 });
    await page.keyboard.press("ArrowDown");
    await expect(cursorIn(pane, 1)).toContainText("1:18");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(cursorIn(pane, 0)).toContainText("0:23");
    await expect(cursorIn(pane, 0)).toBeInViewport({ ratio: 0.98 });
  });

  test(`after scrolling away up and down start from the lines in view (split: ${split})`, async ({ page }) => {
    const { pane } = await openBigDiff(page, { files: [3000], prefs: { split, fullFile: true } });
    await pane.hover();
    for (const [key, half] of [["ArrowDown", "top"], ["ArrowUp", "bottom"]] as const) {
      await page.mouse.wheel(0, 3000);
      await page.waitForTimeout(500);
      const before = await place(pane);
      expect(before).toBeGreaterThan(2000);
      await page.keyboard.press(key);
      const cursor = pane.locator("[data-diff-cursor]").last();
      await expect(cursor).toBeInViewport({ ratio: 0.98 });
      expect(await place(pane)).toBe(before);
      const [box, view] = [(await cursor.boundingBox())!, (await pane.boundingBox())!];
      const offset = half === "top" ? box.y - view.y : view.y + view.height - box.y - box.height;
      expect(offset).toBeLessThan(90);
    }
  });
}

test("after scrolling into another file up and down start from the lines in view there", async ({ page }) => {
  const { pane } = await openBigDiff(page, { files: [900, 900, 900], prefs: { split: true, allFiles: true } });
  await expect(pane.locator(`[data-diff-section="${bigFile(1)}"] [data-diff-line]`).first()).toBeAttached();
  await pane.locator(`[data-diff-section="${bigFile(1)}"]`).evaluate((el) => el.scrollIntoView());
  await pane.hover();
  await page.mouse.wheel(0, 700);
  await page.waitForTimeout(500);
  const before = await place(pane);
  await page.keyboard.press("ArrowDown");
  await expect(cursorIn(pane, 1)).toBeInViewport({ ratio: 0.98 });
  expect(await place(pane)).toBe(before);
});

for (const prefs of [{ split: true, fullFile: true }, { split: false, allFiles: true }]) {
  test(`up goes line by line past the top edge, clear of the bar there (${JSON.stringify(prefs)})`, async ({ page }) => {
    const { pane } = await openBigDiff(page, { files: [900], longEvery: 9, prefs: { ...prefs, wrapLines: true } });
    const cursor = pane.locator("[data-diff-cursor]").last();
    for (let change = 0; change < 3; change += 1) await page.keyboard.press("n");
    const lineNumber = async () => Number(/0:(\d+)/.exec(await cursor.innerText())?.[1]);
    let last = await lineNumber();
    expect(last).toBeGreaterThan(100);
    for (let press = 0; press < 30; press += 1) {
      await page.keyboard.press("ArrowUp");
      const now = await lineNumber();
      // The old and the new text of a changed line have the same number.
      expect([last, last - 1]).toContain(now);
      last = now;
    }
    const [box, view] = [(await cursor.boundingBox())!, (await pane.boundingBox())!];
    // The bar is 2rem high, and a rem is 15px.
    expect(box.y - view.y).toBeGreaterThanOrEqual(29);
    expect(box.y - view.y).toBeLessThan(60);
  });
}
