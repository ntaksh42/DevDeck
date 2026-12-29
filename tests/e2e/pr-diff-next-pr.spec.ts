import { expect, test } from "@playwright/test";

test("steps to the next pull request and back to the same line, and marks unsent comments in the list", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 400 });
  await page.goto("/");
  const grid = page.getByRole("grid", { name: "My review pull requests" });
  await grid.getByRole("row", { selected: true }).focus();
  await page.keyboard.press("v");
  const first = page.getByRole("dialog", { name: "Review files of pull request 101" });
  await expect(first.locator("[data-diff-line]").first()).toBeVisible();
  await page.keyboard.press("j");
  await expect(first.locator('[aria-current="true"]').first()).toContainText("dashboard.ts");
  await expect(first.locator('[data-diff-cursor="true"]')).toBeVisible();
  for (let i = 0; i < 6; i += 1) await page.keyboard.press("ArrowDown");
  const cursor = first.locator('[data-diff-cursor="true"]').first();
  const line = await cursor.getAttribute("data-diff-line");

  // A comment kept for the review stays with its pull request.
  await page.keyboard.press("c");
  await page.keyboard.type("Check this");
  await page.keyboard.press("Alt+j");
  await expect(first).toBeVisible();
  await page.keyboard.press("Control+Shift+Enter");
  await expect(first.getByRole("button", { name: /Submit review \(1\)/ })).toBeVisible();

  await page.keyboard.press("Alt+j");
  const second = page.getByRole("dialog", { name: "Review files of pull request 98" });
  await expect(second.locator("[data-diff-line]").first()).toBeVisible();
  await page.keyboard.press("Alt+k");
  await expect(first.locator('[aria-current="true"]').first()).toContainText("dashboard.ts");
  await expect(cursor).toHaveAttribute("data-diff-line", line!);
  await expect(cursor).toBeInViewport();

  await page.keyboard.press("Alt+j");
  await expect(second).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(grid.getByRole("row", { selected: true })).toContainText("98");
  await expect(grid.getByRole("row", { selected: true })).toBeFocused();
  await expect(grid.getByRole("row").filter({ hasText: "!101" })).toContainText("1 unsent");
});

test("brings the row into view and drops marked rows after stepping far down a long list", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 420 });
  await page.goto("/?scenario=large-data");
  const grid = page.getByRole("grid", { name: "My review pull requests" });
  await grid.getByRole("row", { selected: true }).focus();
  await page.keyboard.press("Shift+ArrowDown");
  await expect(grid.getByRole("row", { selected: true })).toHaveCount(2);
  await page.keyboard.press("v");
  const review = page.locator("[data-diff-review]");
  for (let i = 0; i < 30; i += 1) {
    await expect(review).toBeFocused();
    const label = await review.getAttribute("aria-label");
    await page.keyboard.press("Alt+j");
    await expect(review).not.toHaveAttribute("aria-label", label!);
  }
  const id = (await review.getAttribute("aria-label"))!.match(/\d+/)![0];
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const row = grid.getByRole("row", { selected: true });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(id);
  await expect(row).toBeInViewport();
  await expect(row).toBeFocused();
});
