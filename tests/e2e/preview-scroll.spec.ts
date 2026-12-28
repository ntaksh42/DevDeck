import { expect, test, type Page } from "@playwright/test";

const previewTop = (page: Page) =>
  page.locator('[data-primary-preview="true"]:visible').evaluate((el) => ({ top: el.scrollTop, max: el.scrollHeight - el.clientHeight }));

/** Selects a row, scrolls its preview to the end and goes back to the row, all by keyboard. */
async function readToTheEnd(page: Page) {
  await page.keyboard.press("ArrowRight");
  await expect(page.locator('[data-primary-preview="true"]:visible')).toBeFocused();
  await page.keyboard.press("End");
  await expect.poll(async () => (await previewTop(page)).top).toBeGreaterThan(50);
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator('[role="row"][aria-selected="true"]').first()).toBeFocused();
}

test("another work item is shown from its start, in both columns", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.goto("/?scenario=rich-text");
  await page.getByRole("complementary").first().getByRole("button", { name: /^My Items/ }).click();
  const rows = page.locator('[role="row"][aria-selected]');
  await rows.first().focus();
  const preview = page.getByLabel("Work item preview");
  await expect(preview).toContainText("Implement My Work Items panel");
  await readToTheEnd(page);
  await page.keyboard.press("ArrowDown");
  await expect(preview).toContainText("Validate onboarding");
  expect((await previewTop(page)).max).toBeGreaterThan(50);
  await expect.poll(async () => (await previewTop(page)).top).toBe(0);

  await page.setViewportSize({ width: 2200, height: 420 });
  const side = page.locator('[data-focus-pane="work-item-side"]');
  await expect(side).toBeVisible();
  await expect.poll(() => side.evaluate((el) => { el.scrollTop = 9999; return el.scrollTop; })).toBeGreaterThan(50);
  await rows.nth(1).focus();
  await page.keyboard.press("ArrowUp");
  await expect(preview).toContainText("Implement My Work Items panel");
  await expect.poll(() => side.evaluate((el) => el.scrollTop)).toBe(0);
});

test("another pull request is shown from its start, also one seen before", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await page.goto("/?scenario=rich-text");
  const rows = page.getByRole("grid", { name: "My review pull requests" }).locator('[role="row"][aria-selected]');
  await rows.first().focus();
  await expect(page.getByText("Linked work items").first()).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(rows.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect.poll(async () => (await previewTop(page)).max).toBeGreaterThan(50);
  await readToTheEnd(page);
  await page.keyboard.press("ArrowUp");
  await expect(rows.first()).toHaveAttribute("aria-selected", "true");
  await expect.poll(async () => (await previewTop(page)).max).toBeGreaterThan(50);
  await expect.poll(async () => (await previewTop(page)).top).toBe(0);
});
