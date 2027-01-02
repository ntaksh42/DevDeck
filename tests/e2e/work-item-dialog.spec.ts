import { expect, type Page, test } from "@playwright/test";

/** Opens a work item dialog the way a link to the work item does. */
async function openWorkItem(page: Page, workItemId: number) {
  await page.evaluate((id) => window.dispatchEvent(
    new CustomEvent("azdodeck:navigate:work-item", { detail: { workItemId: id } }),
  ), workItemId);
}

test("opens a work item in a dialog and returns focus on Esc", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/");
  const grid = page.getByRole("grid", { name: "My review pull requests" });
  const row = grid.getByRole("row", { selected: true });
  await row.waitFor();
  await row.focus();

  await openWorkItem(page, 123);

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
  await openWorkItem(page, 123);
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
  await openWorkItem(page, 123);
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

test("keeps the work item draft while opening a linked PR over another diff", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
  await page.evaluate(() => window.dispatchEvent(
    new CustomEvent("azdodeck:navigate:pull-request", { detail: { pullRequestId: 42 } }),
  ));
  await expect(page.getByRole("dialog", { name: "Review files of pull request 42" })).toBeVisible();

  await openWorkItem(page, 123);
  const item = page.getByRole("dialog", { name: "Work item #123" });
  await expect(item.locator("[data-primary-preview='true']")).toBeFocused();
  await page.keyboard.press("m");
  const comment = item.getByRole("textbox", { name: "Comment", exact: true });
  await comment.fill("Keep this draft");
  const link = item.getByRole("button", { name: /^!101 Add rate limiter/ });
  await link.press("Enter");

  const linkedDiff = page.getByRole("dialog", { name: "Review files of pull request 101" });
  await linkedDiff.getByRole("button", { name: "Back", exact: true }).press("Enter");
  await expect(link).toBeFocused();
  await expect(comment).toHaveValue("Keep this draft");
});
