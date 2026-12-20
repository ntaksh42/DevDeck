import { expect, test } from "@playwright/test";

test("Work Item Views keeps the title above both columns and lets comments move by keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1950, height: 760 });
  await page.goto("/?scenario=rich-text");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
  await page.keyboard.press("g");
  await page.keyboard.press("v");
  const preview = page.locator('[data-focus-pane="work-item-preview"]:visible').first();
  const left = preview.locator('[data-focus-pane="work-item-details"]');
  const right = preview.locator('[data-focus-pane="work-item-side"]');
  const comments = '[data-preview-section-header="comments"]';
  await expect(right.locator(comments)).toBeVisible();
  await expect(left.locator('[data-preview-section-header="links"]')).toBeVisible();
  await expect(left.locator('[data-preview-section-header="pullRequests"]')).toBeVisible();
  const title = await preview.getByRole("button", { name: "Edit title", exact: true }).boundingBox();
  const details = await left.boundingBox();
  const side = await right.boundingBox();
  expect(title!.y + title!.height).toBeLessThanOrEqual(side!.y);
  expect(side!.width / (side!.width + details!.width)).toBeCloseTo(0.64, 2);

  await right.locator(comments).press("Alt+ArrowLeft");
  await expect(left.locator(comments)).toBeFocused();
  await left.locator(comments).press("Alt+ArrowRight");
  await expect(right.locator(comments)).toBeFocused();
  await right.locator(comments).press("Enter");
  await expect(right.locator(comments)).toHaveAttribute("aria-expanded", "false");
  await right.locator(comments).press("Enter");
  await expect(right.locator(comments)).toHaveAttribute("aria-expanded", "true");

  await page.setViewportSize({ width: 1200, height: 760 });
  await expect(right).toHaveCount(0);
  await expect(preview.locator(comments)).toBeVisible();
});
