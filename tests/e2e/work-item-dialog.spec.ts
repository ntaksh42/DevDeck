import { expect, test } from "@playwright/test";

test("opens a work item from the palette in a dialog and returns focus on Esc", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/");
  const grid = page.getByRole("grid", { name: "My review pull requests" });
  const row = grid.getByRole("row", { selected: true });
  await row.waitFor();
  await row.focus();

  await page.keyboard.press("Control+k");
  await page.getByPlaceholder("Search work items, PRs, views…").fill("wi:123");
  await page.getByRole("option", { name: /#123 Validate onboarding with PAT credentials/ }).waitFor();
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("dialog", { name: "Work item #123" });
  await expect(dialog.getByRole("button", { name: "Edit title" })).toContainText("Validate onboarding");
  // The preview takes focus, so its shortcuts work at once.
  const preview = dialog.locator("[data-primary-preview='true']");
  await expect(preview).toBeFocused();
  await page.keyboard.press("m");
  await expect(dialog.getByRole("textbox", { name: "Comment" })).toBeFocused();
  await preview.focus();
  await page.screenshot({ path: "review/work-item-dialog.png" });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(row).toBeFocused();
});

test("Tab moves through a dialog opened on top of the work item dialog", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder("Search work items, PRs, views…").fill("wi:123");
  await page.getByRole("option", { name: /#123 Validate onboarding with PAT credentials/ }).waitFor();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Work item #123" }).locator("[data-primary-preview='true']")).toBeFocused();
  await page.keyboard.press("d");
  const create = page.getByRole("dialog").last();
  const focused = () => create.evaluate((el) => {
    const inside = [...el.querySelectorAll("*")];
    return el.contains(document.activeElement) ? inside.indexOf(document.activeElement!) : -1;
  });
  await expect.poll(focused).toBeGreaterThanOrEqual(0);
  const first = await focused();
  await page.keyboard.press("Tab");
  const second = await focused();
  await page.keyboard.press("Tab");
  expect(new Set([first, second, await focused()]).size).toBe(3);
});

test("asks before closing a dialog with an unsent comment", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder("Search work items, PRs, views…").fill("wi:123");
  await page.getByRole("option", { name: /#123 Validate onboarding with PAT credentials/ }).waitFor();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Work item #123" });
  await expect(dialog.locator("[data-primary-preview='true']")).toBeFocused();
  await page.keyboard.press("m");
  const comment = dialog.getByRole("textbox", { name: "Comment" });
  await comment.fill("draft");
  await dialog.getByRole("button", { name: "Close", exact: true }).press("Enter");

  const confirm = page.getByRole("alertdialog", { name: "Discard unsaved changes?" });
  await expect(confirm).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(confirm).toBeHidden();
  await expect(comment).toHaveValue("draft");

  await dialog.getByRole("button", { name: "Close", exact: true }).press("Enter");
  await confirm.getByRole("button", { name: "Discard" }).press("Enter");
  await expect(dialog).toBeHidden();
});
