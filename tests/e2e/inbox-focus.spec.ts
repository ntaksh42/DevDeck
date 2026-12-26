import { expect, test } from "@playwright/test";

test("Inbox uses row focus and Ctrl+G returns from the preview to the selected row", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
  const list = page.getByRole("listbox", { name: "Inbox items" });
  const row = list.getByRole("option").filter({ hasText: "!103 " });
  await row.click();
  await expect(row).toBeFocused();
  const focusedShadow = await row.evaluate((el) => getComputedStyle(el).boxShadow);
  await page.keyboard.press("Shift+Tab");
  await expect(row).not.toBeFocused();
  await page.keyboard.press("Control+g");
  await expect(row).toBeFocused();

  await page.keyboard.press("Control+p");
  await expect(page.locator('[data-primary-preview="true"]')).toBeFocused();
  expect(await row.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe(focusedShadow);
  await page.keyboard.press("Control+g");
  await expect(row).toBeFocused();
  expect(await row.evaluate((el) => getComputedStyle(el).boxShadow)).toBe(focusedShadow);

  await page.keyboard.press("j");
  await expect(list.getByRole("option").filter({ hasText: "!189 " })).toBeFocused();
  await page.keyboard.press("k");
  await expect(row).toBeFocused();
});

test("Ctrl+G returns from Agent conversations to the Inbox row", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
  const row = page.getByRole("listbox", { name: "Inbox items" }).getByRole("option").filter({ hasText: "!42 Add pull request search dashboard" });
  await row.click();
  await page.keyboard.press("q");
  const conversations = page.getByLabel("Agent conversations");
  await conversations.focus();
  await page.keyboard.press("Control+g");
  await expect(row).toBeFocused();
});

test("an Inbox row opens in place, and the keyboard goes in, out and closes it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
  const list = page.getByRole("listbox", { name: "Inbox items" });
  const row = list.getByRole("option").filter({ hasText: "!42 " });
  const next = list.getByRole("option").filter({ hasText: "#123 " });
  await row.focus(); // Open from the start.
  const details = page.getByRole("region", { name: "Open item" });
  await expect(details).toContainText("未指定の場合も確認してください");
  await expect(details.getByRole("region", { name: "Context" })).toContainText("dashboard.ts:7");
  // The details sit between their row and the next one, whatever their height.
  const seam = async () => {
    const [from, body, to] = await Promise.all([row.boundingBox(), details.boundingBox(), next.boundingBox()]);
    return [Math.round(body!.y - from!.y - from!.height), Math.round(to!.y - body!.y - body!.height)];
  };
  await expect.poll(async () => (await seam()).every((gap) => Math.abs(gap) <= 1)).toBe(true);
  await page.keyboard.press("d");
  await expect(details.getByRole("heading", { name: "Summary" })).toBeVisible();
  await expect.poll(async () => (await seam()).every((gap) => Math.abs(gap) <= 1)).toBe(true);

  await page.keyboard.press("Enter");
  await expect(details).toBeFocused();
  await page.keyboard.press("m");
  await expect(page.getByPlaceholder(/^Reply to /)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(details).toBeHidden();
  await page.keyboard.press("j");
  await expect(next).toBeFocused();
  await expect(details).toBeHidden();
  await page.keyboard.press("ArrowRight");
  await expect(details).toContainText("影響範囲");

  // Escape goes out one step at a time: reply box, row, closed. So does a second click on the row.
  await page.keyboard.press("m");
  await expect(details.locator("textarea")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(next).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
  await next.click();
  await expect(details).toBeVisible();
  await page.waitForTimeout(600); // Not a double click.
  await next.click();
  await expect(details).toBeHidden();
  await expect(next).toBeFocused();
});

test("Space reads through long Inbox details and the row keeps the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 500 });
  await page.goto("/?scenario=large-data");
  await page.locator("nav").getByRole("button", { name: /^Inbox/ }).click();
  const list = page.getByRole("listbox", { name: "Inbox items" });
  const row = list.locator('[aria-selected="true"]');
  await list.getByRole("option").nth(1).click();
  const details = page.getByRole("region", { name: "Open item" });
  await details.getByRole("button", { name: /Show \d+ earlier comments/ }).click();
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
  const reply = page.getByPlaceholder("Comment…");
  for (let i = 0; i < 6; i++) await page.keyboard.press("Space");
  await expect(row).toBeFocused();
  await expect(row).not.toBeInViewport();
  // The reply box stays at the bottom of the view.
  await expect(reply).toBeInViewport();
  await page.keyboard.press("j");
  await expect(row).toBeInViewport();
  await expect(row).toBeFocused();
});
