import { expect, test } from "@playwright/test";

test("Enter on the palette close button returns to the current view without running a command", async ({ page }) => {
  await page.goto("/");
  const grid = page.getByRole("grid", { name: "My review pull requests" });
  await grid.waitFor();
  await grid.focus();
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  const selected = palette.locator('button[aria-current="true"]');
  await selected.focus();
  const firstLabel = await selected.innerText();
  await page.keyboard.press("ArrowDown");
  await expect(selected).toBeFocused();
  await expect(selected).not.toHaveText(firstLabel);
  await page.keyboard.press("ArrowUp");
  await expect(selected).toBeFocused();
  await expect(selected).toHaveText(firstLabel);
  await palette.getByRole("button", { name: "Close command palette" }).focus();
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  await page.keyboard.press("ArrowDown");
  await expect(grid).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pull Requests My Reviews" })).toBeVisible();
});

test("the palette above help owns Tab and Escape until closed", async ({ page }) => {
  await page.goto("/");
  const grid = page.getByRole("grid", { name: "My review pull requests" });
  await grid.focus();
  await page.keyboard.press("F1");
  const filter = page.getByPlaceholder("Filter shortcuts…");
  await expect(filter).toBeFocused();
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette.getByRole("combobox")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(palette.getByRole("button", { name: "Close command palette" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(palette.getByRole("combobox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();
  await expect(filter).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(grid).toBeFocused();
});

test("Ctrl+F in help filters shortcuts without changing My Reviews", async ({ page }) => {
  await page.goto("/");
  const grid = page.getByRole("grid", { name: "My review pull requests" });
  await grid.focus();
  const rows = grid.getByRole("row");
  await expect(rows.first()).toBeVisible();
  const count = await rows.count();
  await page.keyboard.press("F1");
  const filter = page.getByPlaceholder("Filter shortcuts…");
  await expect(filter).toBeFocused();
  await page.keyboard.press("Control+f");
  await page.keyboard.type("xyz");
  await expect(filter).toHaveValue("xyz");
  await page.keyboard.press("Escape");
  await expect(filter).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(grid).toBeFocused();
  await expect(rows).toHaveCount(count);
});
