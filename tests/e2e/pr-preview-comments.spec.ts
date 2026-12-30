import { expect, test } from "@playwright/test";

test("the comment badge opens and closes the comments, and another pull request starts closed", async ({ page }) => {
  await page.goto("/?scenario=rich-text");
  const review = page.locator('[data-focus-pane="review"]:visible').first();
  const badge = review.getByRole("button", { name: /^\d+ unresolved$/ });
  const comments = review.locator("[data-pr-comments]");
  const add = review.getByRole("button", { name: "Add a comment…" });
  await expect(badge).toHaveAttribute("aria-expanded", "false");
  await expect(comments).toBeHidden();
  // The row that stood here is gone.
  await expect(review.getByRole("button", { name: /Review files/ })).toHaveCount(0);

  await badge.focus();
  await page.keyboard.press("Enter");
  await expect(badge).toHaveAttribute("aria-expanded", "true");
  await expect(add).toBeInViewport();
  await page.keyboard.press("Space");
  await expect(comments).toBeHidden();

  const grid = page.getByRole("grid", { name: "My review pull requests" });
  await grid.getByRole("row", { selected: true }).focus();
  await page.keyboard.press("m");
  await expect(review.getByPlaceholder("Add a comment…", { exact: true })).toBeFocused();
  await expect(badge).toHaveAttribute("aria-expanded", "true");

  await grid.getByRole("row", { selected: true }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(comments).toBeAttached();
  await expect(comments).toBeHidden();
});
