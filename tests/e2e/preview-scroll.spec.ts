import { expect, test, type Page } from "@playwright/test";

/** The scroll area of the preview on screen. */
const preview = (page: Page) => page.locator('[data-primary-preview="true"]:visible').first();
const topOf = (page: Page) => preview(page).evaluate((el) => Math.round(el.scrollTop));

async function open(page: Page, view: "reviews" | "work items", scenario: string) {
  await page.setViewportSize({ width: 1600, height: 420 });
  await page.goto(`/?scenario=${scenario}`);
  const reviews = page.getByRole("grid", { name: "My review pull requests" });
  await expect(reviews).toBeVisible();
  if (view === "reviews") return reviews;
  await page.keyboard.press("g");
  await page.keyboard.press("w");
  return page.getByRole("grid", { name: "Work items", exact: true });
}

for (const view of ["reviews", "work items"] as const) {
  test(`the preview of another item starts at its top (${view})`, async ({ page }) => {
    const grid = await open(page, view, "large-data");
    const rows = grid.locator('[role="row"][aria-selected]');
    const shows = async (index: number) => {
      await expect(rows.nth(index)).toHaveAttribute("aria-selected", "true");
      await expect.poll(() => preview(page).evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(100);
      await page.waitForTimeout(500);
    };
    await rows.first().click();
    await shows(0);
    // Both were shown before, so neither takes the place of a loading message.
    await page.keyboard.press("ArrowDown");
    await shows(1);
    await page.keyboard.press("ArrowUp");
    await shows(0);
    await preview(page).evaluate((el) => { el.scrollTop = 100; });
    await expect.poll(() => topOf(page)).toBe(100);
    await page.keyboard.press("ArrowDown");
    await shows(1);
    expect(await topOf(page)).toBe(0);
  });
}

for (const key of ["m", "Shift+M"]) {
  test(`scrolling away from the comment box opened with ${key} is not undone by content that arrives later`, async ({ page }) => {
    const grid = await open(page, "reviews", "default");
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
