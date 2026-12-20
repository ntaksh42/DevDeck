import { expect, test } from "@playwright/test";

test("large result HTML has a keyboard path to external opening without an iframe", async ({ page }) => {
  test.setTimeout(60_000);
  await page.route((url) => url.pathname === "/src/lib/demo/settings.ts", async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    expect(source).toContain("tooLarge: false");
    const body = source.replaceAll("tooLarge: false", "tooLarge: true");
    await route.fulfill({ response, body });
  });
  for (const key of ["Enter", "o"]) {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.getByRole("tab", { name: /^Result\b/ }).click();
    await expect(page.getByText(/File is too large/)).toBeVisible();
    const open = page.getByRole("button", { name: "Open in browser (o)" });
    const panel = open.locator("xpath=ancestor::*[@data-primary-preview='true']");
    await expect(panel.locator("iframe")).toHaveCount(0);
    // Reach the explicit open action through the panel's normal tab order
    // (past the toolbar's Agent and browser buttons).
    await panel.focus();
    for (let i = 0; i < 4 && !(await open.evaluate((el) => el === document.activeElement)); i += 1) {
      await page.keyboard.press("Tab");
    }
    await expect(open).toBeFocused();
    await page.keyboard.press(key);
    // Browser preview cannot open local paths; this error proves the action
    // reached openLocalPath through both keyboard routes.
    await expect(page.getByText("Opening local files is only available in the desktop app.")).toBeVisible();
  }
});
