import { expect, test, type Page } from "@playwright/test";

const press = async (page: Page, keys: string) => { for (const key of keys) await page.keyboard.press(key); };
const selected = '[role="row"][aria-selected="true"], [id^="inbox-row"][aria-selected="true"]';

/** The scroll area `row` is in. */
const listOf = (page: Page, row: string) => page.locator(row).first().evaluateHandle((element) => {
  let pane = element.parentElement!;
  while (!/auto|scroll/.test(getComputedStyle(pane).overflowY) || pane.scrollHeight <= pane.clientHeight) pane = pane.parentElement!;
  return pane;
});

for (const { view, keys, away } of [
  { view: "My Reviews", keys: "gr", away: "gi" },
  { view: "My Items", keys: "gw", away: "gi" },
  { view: "Inbox", keys: "gi", away: "gr" },
]) {
  test(`${view} shows the same row at the same place after a visit to another view`, async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 600 });
    await page.goto("/?scenario=large-data");
    await expect(page.getByRole("grid", { name: "My review pull requests" })).toBeVisible();
    await press(page, keys);
    await expect(page.locator(selected).first()).toBeVisible();
    for (let step = 0; step < 40; step += 1) await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(300);
    const text = await page.locator(selected).first().innerText();
    // Not where a jump to the row would leave it.
    await (await listOf(page, selected)).evaluate((pane) => { pane.scrollTop += 100; });
    await page.waitForTimeout(200);
    const place = async () => Math.round((await page.locator(selected).first().boundingBox())!.y);
    const before = await place();
    await press(page, away);
    await expect.poll(() => page.locator(selected).first().innerText()).not.toBe(text);
    await press(page, keys);
    await expect(page.locator(selected).first()).toBeVisible();
    await page.waitForTimeout(300);
    expect(await page.locator(selected).first().innerText()).toBe(text);
    expect(Math.abs(await place() - before)).toBeLessThanOrEqual(1);
    // The arrow keys go on from there.
    await page.keyboard.press("ArrowDown");
    await expect(page.locator(selected).first()).not.toHaveText(text);
    await expect(page.locator(selected).first()).toBeInViewport({ ratio: 1 });
  });
}

for (const { view, keys } of [{ view: "My Items", keys: "gw" }, { view: "Inbox", keys: "gi" }]) {
  test(`Tab never moves the focus under a heading or the reply box of the preview (${view})`, async ({ page }) => {
    await page.setViewportSize({ width: 1500, height: 480 });
    await page.goto("/?scenario=default");
    await expect(page.getByRole("grid", { name: "My review pull requests" })).toBeVisible();
    await press(page, keys);
    const preview = page.locator("[data-primary-preview]:visible").first();
    await expect(preview.locator("[data-section-header], [data-reply-area]").first()).toBeVisible();
    await page.waitForTimeout(500);
    await preview.evaluate((pane) => pane.querySelector<HTMLElement>("button, a")!.focus());
    const covered: string[] = [];
    for (const key of ["Tab", "Shift+Tab"]) {
      for (let step = 0; step < 70; step += 1) {
        await page.keyboard.press(key);
        const name = await page.evaluate(() => {
          const element = document.activeElement as HTMLElement;
          const box = element.getBoundingClientRect();
          if (!element.closest("[data-primary-preview]") || element.tagName === "IFRAME" || !box.height || box.height > 100) return null;
          const seen = (y: number) => {
            const at = document.elementFromPoint(box.left + box.width / 2, y);
            return !at || element.contains(at) || at.contains(element);
          };
          return seen(box.top + 2) && seen(box.bottom - 2) ? null : element.innerText || element.tagName;
        });
        if (name) covered.push(`${key}: ${name}`);
      }
    }
    expect(covered).toEqual([]);
  });
}
