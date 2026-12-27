import { expect, test } from "@playwright/test";

test("leaving history with Tab reveals the focused All tab", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
  await page.keyboard.press("Control+Shift+f");
  const input = page.getByRole("searchbox", { name: /Search across Pull Requests/i });
  await input.fill("auth");
  await input.press("Enter");
  await page.getByRole("listbox", { name: "Search result rows" }).waitFor();
  await input.clear();
  await input.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("ArrowDown");
  const entry = page.getByRole("menuitem", { name: /auth/i });
  await expect(entry).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("tab", { name: /^All/ })).toBeFocused();
  await expect(entry).toBeHidden();
});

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

test("Ctrl+K opens the palette without moving the selected search result", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
  await page.keyboard.press("Control+Shift+f");
  const input = page.getByRole("searchbox", { name: /Search across Pull Requests/i });
  await input.fill("auth");
  await input.press("Enter");
  const rows = page.getByRole("listbox", { name: "Search result rows" }).getByRole("option");
  await expect(rows.nth(1)).toBeVisible();
  await input.press("ArrowDown");
  await page.keyboard.press("j");
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
  await expect(rows.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press("k");
  await expect(rows.first()).toBeFocused();
});
