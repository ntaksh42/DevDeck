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

test("Inbox ties the selected notification to its reply action", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
  const list = page.getByRole("listbox", { name: "Inbox items" });
  await list.getByRole("option").filter({ hasText: "!42 " }).click();
  const notification = page.getByRole("region", { name: "Selected notification" });
  await expect(notification).toContainText("未指定の場合も確認してください");
  await expect(notification).toContainText("dashboard.ts:7");
  const jump = notification.getByRole("button", { name: /dashboard.ts:7/ });
  await jump.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-inbox-context]")).toBeFocused();
  await page.keyboard.press("Control+g");
  await expect(list.getByRole("option", { selected: true })).toBeFocused();
  await page.keyboard.press("j");
  await expect(notification).toContainText("影響範囲");
  await expect(notification).not.toContainText("dashboard.ts:7");
  await page.keyboard.press("k");
  const reply = notification.getByRole("button", { name: /Reply to thread/ });
  await reply.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByPlaceholder("Reply…", { exact: true })).toBeFocused();
});
