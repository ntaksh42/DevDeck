import { expect, test } from "@playwright/test";

test("Search view opens with Ctrl+Shift+F and searches across PR, WI, Wiki, and Code", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("grid", { name: "My review pull requests" })).toBeVisible();

  await page.keyboard.press("Control+Shift+f");
  const input = page.getByRole("searchbox", { name: /Search across Pull Requests/i });
  await expect(input).toBeFocused();

  await input.fill("auth");
  await input.press("Enter");

  const results = page.getByRole("listbox", { name: "Search result rows" });
  await expect(results).toBeVisible();
  await expect(results.getByRole("option", { name: /auth\.ts/i })).toBeVisible();

  await page.getByRole("tab", { name: /Code/ }).click();
  await expect(results.getByRole("option", { name: /auth\.ts/i })).toBeVisible();

  await page.getByRole("tab", { name: /All/ }).click();
  await input.focus();
  await input.press("ArrowDown");
  await expect(results.getByRole("option").first()).toBeFocused();
});
