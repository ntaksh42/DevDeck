import { expect, test } from "@playwright/test";

for (const view of ["reviews", "work items"]) {
  for (const key of view === "reviews" ? ["m", "Control+m", "Shift+M"] : ["m", "Control+m"]) {
    test(`${view} reveals the full comment input from Result with ${key}`, async ({ page }) => {
      await page.setViewportSize({ width: 1150, height: 540 });
      await page.goto("/?scenario=rich-text");
      const reviews = page.getByRole("grid", { name: "My review pull requests" });
      await expect(reviews).toBeVisible();
      if (view === "work items") {
        await page.keyboard.press("g");
        await page.keyboard.press("w");
      }
      const grid = view === "reviews" ? reviews : page.getByRole("grid", { name: "Work items", exact: true });
      await expect(grid).toBeVisible();
      await page.getByRole("tab", { name: /^Result/ }).click();
      await grid.focus();
      await page.keyboard.press(key);
      if (key === "Shift+M") {
        await expect(page.getByRole("button", { name: "Reply", exact: true }).first()).toBeFocused();
        await page.keyboard.press("Enter");
      }
      const name = view === "work items" ? "Comment" : key === "Shift+M" ? "Reply…" : "Add a comment…";
      const input = page.getByRole("textbox", { name, exact: true });
      await expect(input).toBeFocused();
      await page.keyboard.type("draft");
      await expect(input).toHaveValue("draft");
      await expect(input).toBeInViewport({ ratio: 0.99 });
    });
  }
}

test("return to a thread draft after navigating back to the grid", async ({ page }) => {
  await page.setViewportSize({ width: 1150, height: 540 });
  await page.goto("/?scenario=rich-text");
  const grid = page.getByRole("grid", { name: "My review pull requests" });
  const reply = page.getByRole("button", { name: "Reply", exact: true }).first();
  await expect(reply).toBeVisible();
  await grid.focus();
  await page.keyboard.press("Shift+M");
  await expect(reply).toBeFocused();
  await page.keyboard.press("Enter");
  const input = page.getByRole("textbox", { name: "Reply…", exact: true });
  await expect(input).toBeFocused();
  await page.keyboard.type("unfinished");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Control+g");
  await expect.poll(() => grid.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Shift+M");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("unfinished");
  await expect(input).toBeInViewport({ ratio: 0.99 });
});
