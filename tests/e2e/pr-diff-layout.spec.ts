import { expect, test } from "@playwright/test";
import { openBigDiff } from "./diffScroll";

test("a comment box stays as wide as the pane beside long lines", async ({ page }) => {
  const { pane } = await openBigDiff(page, { files: [60], longEvery: 1, prefs: { split: false, wrapLines: false } });
  await page.keyboard.press("c");
  const box = pane.getByPlaceholder("Write a comment…");
  await expect(box).toBeVisible();
  const inside = async () => {
    const [view, at] = [(await pane.boundingBox())!, (await box.boundingBox())!];
    return at.x >= view.x && at.x + at.width <= view.x + view.width;
  };
  expect(await pane.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  expect(await inside()).toBe(true);
  await pane.evaluate((el) => { el.scrollLeft = 400; });
  await expect.poll(inside).toBe(true);
});
