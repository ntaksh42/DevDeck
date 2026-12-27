import { expect, test } from "@playwright/test";
import { bigFile, openBigDiff, showFile } from "./diffScroll";

// Every step of the wheel is checked.
test.describe.configure({ timeout: 60_000 });

test("scrolling past viewed files neither opens nor folds them", async ({ page }) => {
  const { review, pane } = await openBigDiff(page, { files: [60, 90, 300, 40, 700, 80, 120, 260], prefs: { split: true, allFiles: true } });
  const section = (index: number) => pane.locator(`[data-diff-section="${bigFile(index)}"]`);
  const folded = () => pane.locator('[data-diff-section] button[aria-expanded="false"]').count();
  // The first one is being read: it stays open until the reader goes to another file.
  for (const index of [0, 1, 3, 5]) await section(index).getByRole("checkbox", { name: "Viewed" }).check();
  await expect.poll(folded).toBe(3);
  await expect(section(0).locator("[data-diff-line]").first()).toBeVisible();

  // Ticking the boxes scrolled to them.
  await pane.evaluate((el) => { el.scrollTop = 0; });
  await pane.hover();
  const entered = new Set<string>();
  for (const by of [120, -120]) {
    for (let i = 0; i < 40; i += 1) {
      const to = await pane.evaluate((el, by) => Math.min(el.scrollHeight - el.clientHeight, Math.max(0, el.scrollTop + by)), by);
      await page.mouse.wheel(0, by);
      // The end of the page can lie on a fraction of a pixel.
      await expect.poll(() => pane.evaluate((el, to) => Math.abs(el.scrollTop - to), to), `step ${i} by ${by}`).toBeLessThan(1.5);
      expect(await folded()).toBe(3);
      entered.add((await review.locator('[data-diff-file][aria-current="true"]').getAttribute("data-diff-file"))!);
    }
  }
  expect(entered).toContain(bigFile(1));
  expect(await pane.evaluate((el) => el.scrollTop)).toBe(0);

  // Going to a file opens it, and folds the viewed one that was read.
  await showFile(pane, review, 1);
  await expect(section(1).locator("[data-diff-line]").first()).toBeVisible();
  await expect(section(0).locator('button[aria-expanded="false"]')).toBeVisible();
});

test("a file left by scrolling folds when it is marked as viewed", async ({ page }) => {
  const { review, pane } = await openBigDiff(page, { files: [60, 90, 300], prefs: { split: true, allFiles: true } });
  const first = pane.locator(`[data-diff-section="${bigFile(0)}"]`);
  await pane.hover();
  await expect.poll(async () => {
    await page.mouse.wheel(0, 120);
    return review.locator('[data-diff-file][aria-current="true"]').getAttribute("data-diff-file");
  }).toBe(bigFile(1));
  await review.getByRole("checkbox", { name: `Viewed: ${bigFile(0)}` }).click();
  await expect(first.locator('button[aria-expanded="false"]')).toBeAttached();
});
