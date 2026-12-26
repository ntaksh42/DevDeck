import { expect, test } from "@playwright/test";

test("Inbox comment groups can be switched and processed entirely by keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/");
  await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
  const list = page.getByRole("listbox", { name: "Inbox items" });
  const rows = list.getByRole("option");
  await expect(rows).toHaveCount(7);
  await rows.first().click();
  // The group switch sits in the tab band; Shift+Tab passes the column
  // filter buttons and the panel's Move button first. It must stay reachable
  // within a handful of presses.
  const backToGroups = async () => {
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("Shift+Tab");
      const onGroup = await page.evaluate(
        () => document.activeElement?.getAttribute("role") === "radio",
      );
      if (onGroup) return;
    }
  };
  await backToGroups();
  await expect(page.getByRole("radio", { name: "All", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Mentions", exact: true })).toBeFocused();
  await expect(rows).toHaveCount(3);
  await page.keyboard.press("Enter");
  await expect(rows.first()).toBeFocused();
  await page.keyboard.press("j");
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press("x");
  await backToGroups();
  await page.keyboard.press("ArrowRight");
  await expect(rows).toHaveCount(1);
  await expect(page.getByText(/marked \(Esc clears\)/)).toBeHidden();
  await page.keyboard.press("Enter");
  await expect(rows.first()).toBeFocused();
  await page.keyboard.press("z");
  await page.keyboard.press("1");
  await expect(rows).toHaveCount(0);
  await expect(list).toBeFocused();
  await page.keyboard.press("u");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toBeFocused();
  await page.keyboard.press("e");
  await expect(rows).toHaveCount(0);
  await backToGroups();
  await expect(page.getByRole("radio", { name: "Replies", exact: true })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(rows).toHaveCount(6);
});
