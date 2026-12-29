import { expect, test } from "@playwright/test";
import { bigFile, openBigDiff } from "./diffScroll";

test("scrolling with the middle button moves on to the file at the top, and a click in the list ends it", async ({ page }) => {
  const { review, pane } = await openBigDiff(page, { files: [900, 900, 900, 20], prefs: { split: true, allFiles: true } });
  const current = review.locator('[data-diff-file][aria-current="true"]');
  await expect(current).toHaveAttribute("data-diff-file", bigFile(0));
  await expect(pane.locator(`[data-diff-section="${bigFile(1)}"] [data-diff-line]`).first()).toBeAttached();
  // Exercise the app's glide handling without starting the native autoscroll
  // overlay, which can consume the next click before it reaches the app.
  await pane.dispatchEvent("pointerdown", { button: 1, pointerType: "mouse" });
  await pane.dispatchEvent("pointerup", { button: 1, pointerType: "mouse" });
  await page.waitForTimeout(600);
  await pane.evaluate((el, path) => {
    const section = [...el.querySelectorAll<HTMLElement>("[data-diff-section]")].find((candidate) => candidate.dataset.diffSection === path)!;
    el.scrollTop += section.getBoundingClientRect().top - el.getBoundingClientRect().top + 60;
  }, bigFile(1));
  await expect(current).toHaveAttribute("data-diff-file", bigFile(1));
  // The last file is too short to get to the top: the file chosen stays the current one.
  await review.locator(`[data-diff-file="${bigFile(3)}"]`).click();
  await page.waitForTimeout(700);
  await expect(current).toHaveAttribute("data-diff-file", bigFile(3));
});
