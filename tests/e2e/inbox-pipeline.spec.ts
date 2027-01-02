import { expect, test } from "@playwright/test";

test("a failed pipeline in the Inbox opens its own run in Pipelines with the keyboard", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
  const list = page.getByRole("listbox", { name: "Inbox items" });
  const row = list.getByRole("option").filter({ hasText: "20260613.4" });
  await row.click();
  const item = page.getByRole("region", { name: "Selected item" });
  await expect(item).toContainText("Build › Publish › Push to registry");
  await expect(item).toContainText("unauthorized: authentication required");
  await page.keyboard.press("Shift+Enter");
  // Not the pipeline's latest run (20260613.3), which the board shows by default.
  await expect(page.getByText("Watched pipelines").first()).toBeVisible();
  await expect(page.getByText("Push to registry").first()).toBeVisible();
  // The keyboard is in the run, and Queue run is about its pipeline.
  await expect(page.locator("[data-primary-preview='true']")).toBeFocused();
  await expect(page.getByRole("button", { name: "Queue run" })).toHaveAccessibleDescription("CI");
  await page.keyboard.press("Escape");
  // Back on the board, on the row of the run that was shown.
  await expect(page.getByRole("grid", { name: "CI runs" }).getByRole("row", { name: /20260613\.4/ })).toBeFocused();
});
