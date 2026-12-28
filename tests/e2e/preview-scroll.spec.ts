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

/** The scroll area of the preview on screen. */
const preview = (page: Page) => page.locator('[data-primary-preview="true"]:visible').first();
const topOf = (page: Page) => preview(page).evaluate((el) => Math.round(el.scrollTop));

async function openReviews(page: Page) {
  await page.setViewportSize({ width: 1600, height: 420 });
  await page.goto("/?scenario=default");
  const reviews = page.getByRole("grid", { name: "My review pull requests" });
  await expect(reviews).toBeVisible();
  return reviews;
}

for (const key of ["m", "Shift+M"]) {
  test(`scrolling away from the comment box opened with ${key} is not undone by content that arrives later`, async ({ page }) => {
    const grid = await openReviews(page);
    await page.getByRole("button", { name: /comments/ }).first().waitFor();
    await grid.locator('[role="row"][aria-selected]').first().click();
    await page.keyboard.press(key);
    // Until the reader scrolls, the box is followed.
    await expect.poll(() => topOf(page)).toBeGreaterThan(100);
    await page.waitForTimeout(500);
    const grow = () => preview(page).evaluate((el) => {
      const late = document.createElement("div");
      late.style.height = "300px";
      (document.activeElement!.closest("[data-unresolved-thread]")?.parentElement ?? el.firstElementChild!).prepend(late);
    });
    const followed = await topOf(page);
    await grow();
    await expect.poll(() => topOf(page)).toBeGreaterThan(followed + 250);
    await preview(page).hover();
    await page.mouse.wheel(0, -5000);
    await expect.poll(() => topOf(page)).toBe(0);
    await grow();
    await page.waitForTimeout(400);
    expect(await topOf(page)).toBe(0);
  });
}
