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

test("Inbox shows the selected row's conversation, and the keyboard goes in and out of it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
  const list = page.getByRole("listbox", { name: "Inbox items" });
  const row = list.getByRole("option").filter({ hasText: "!42 " });
  const next = list.getByRole("option").filter({ hasText: "#123 " });
  await row.focus();
  const item = page.getByRole("region", { name: "Selected item" });
  await expect(item).toContainText("未指定の場合も確認してください");
  await expect(item.getByRole("region", { name: "Context" })).toContainText("dashboard.ts:7");
  // One line runs under the list's column names and the item's title.
  const bottoms = await Promise.all([page.getByRole("toolbar", { name: "Inbox columns" }), page.getByRole("heading", { name: /!42/ }).locator("..")]
    .map((locator) => locator.evaluate((el) => el.getBoundingClientRect().bottom)));
  expect(Math.abs(bottoms[0] - bottoms[1])).toBeLessThanOrEqual(1.5);
  await page.keyboard.press("d");
  await expect(item.getByRole("heading", { name: "Summary" })).toBeVisible();

  await page.keyboard.press("Enter");
  await expect(item).toBeFocused();
  await page.keyboard.press("m");
  await expect(page.getByPlaceholder(/^Reply to /)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(item).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(row).toBeFocused();
  await page.keyboard.press("j");
  await expect(next).toBeFocused();
  await expect(item).toContainText("影響範囲");
});

test("Inbox sorts and filters by type from the column header with the keyboard", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
  const list = page.getByRole("listbox", { name: "Inbox items" });
  const rows = list.getByRole("option");
  await expect(rows).toHaveCount(7);
  await page.getByRole("button", { name: "Sort by Type" }).press("Enter");
  // Sorted inside each heading.
  await expect(rows.nth(3)).toContainText("#123");
  await page.keyboard.press("ArrowRight");
  const filter = page.getByRole("button", { name: "Filter by Type" });
  await expect(filter).toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("checkbox", { name: "WIT" }).press("Space");
  await expect(rows).toHaveCount(5);
  await page.keyboard.press("Escape");
  await expect(filter).toBeFocused();
  await page.keyboard.press("Control+g");
  await expect(list.getByRole("option", { selected: true })).toBeFocused();
});

test("Space scrolls a long Inbox conversation and the row keeps the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 500 });
  await page.goto("/?scenario=large-data");
  await page.locator("nav").getByRole("button", { name: /^Inbox/ }).click();
  const list = page.getByRole("listbox", { name: "Inbox items" });
  const row = list.locator('[aria-selected="true"]');
  await list.getByRole("option").nth(1).click();
  const item = page.getByRole("region", { name: "Selected item" });
  await item.getByRole("button", { name: /Show \d+ earlier comments/ }).click();
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Space");
  await expect.poll(() => item.evaluate((el) => el.scrollTop)).toBeGreaterThan(200);
  await expect(row).toBeFocused();
  // The reply box stays at the bottom of the view.
  await expect(page.getByPlaceholder("Comment…")).toBeInViewport();
});

// Focusing an input that sticks out of the tab strip scrolled the whole list sideways.
for (const width of [1100, 1280]) {
  test(`Ctrl+F keeps the Inbox list in place in a ${width}px window`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
    const list = page.getByRole("listbox", { name: "Inbox items" });
    await list.getByRole("option").first().click();
    const before = await list.boundingBox();
    await page.keyboard.press("Control+f");
    const input = page.getByRole("textbox", { name: "Filter inbox items" });
    await expect(input).toBeFocused();
    await page.keyboard.type("a");
    expect((await list.boundingBox())?.x).toBe(before?.x);

    const inputBox = (await input.boundingBox())!;
    const closeBox = (await page.getByRole("button", { name: "Close filter" }).boundingBox())!;
    expect(inputBox.width).toBeGreaterThan(40);
    expect(closeBox.x + closeBox.width).toBeLessThanOrEqual(before!.x + before!.width);
  });
}
