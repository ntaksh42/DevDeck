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

test("Split turns into Unified in a narrow window and back, at the same line", async ({ page }) => {
  const { review, pane } = await openBigDiff(page, { files: [900], viewport: { width: 1400, height: 800 }, prefs: { split: true, fullFile: true } });
  const halves = pane.locator('[data-diff-side="left"]');
  await expect(halves.first()).toBeAttached();
  for (let step = 0; step < 6; step += 1) await page.keyboard.press("n");
  const cursor = pane.locator("[data-diff-cursor]").first();
  await expect(cursor).toBeInViewport();
  const text = await cursor.textContent();
  await page.setViewportSize({ width: 1050, height: 800 });
  await expect(halves).toHaveCount(0);
  await expect(review.getByRole("button", { name: "Unified", pressed: true })).toBeVisible();
  await expect(cursor).toBeInViewport();
  expect(await cursor.textContent()).toContain(text!.replace(/^\D*\d+\D/, "").trim().slice(-6));
  await page.setViewportSize({ width: 1400, height: 800 });
  await expect(halves.first()).toBeAttached();
  await expect(cursor).toBeInViewport();
  // Chosen in a narrow window, Split stays.
  await page.setViewportSize({ width: 1050, height: 800 });
  await expect(halves).toHaveCount(0);
  await page.keyboard.press("d");
  await expect(halves.first()).toBeAttached();
});
