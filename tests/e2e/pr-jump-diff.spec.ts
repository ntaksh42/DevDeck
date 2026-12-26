import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.open = (url) => {
      document.body.dataset.opened = String(url);
      return null;
    };
  });
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
});

test("Enter on a notification opens the matching PR diff", async ({ page }) => {
  await page.locator("nav").getByRole("button", { name: /^Notifications/ }).click();
  const grid = page.getByRole("grid", { name: "Notifications" });
  await grid.getByRole("row").filter({ hasText: "Add pull request search dashboard" }).first().press("Enter");
  await expect(page.getByRole("dialog", { name: "Review files of pull request 42" })).toBeVisible();
});

test("Inbox jumps directly into the diff and keeps a PR browser action", async ({ page }) => {
  await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
  const list = page.getByRole("listbox", { name: "Inbox items" });
  await list.getByRole("option").filter({ hasText: "!42 Add pull request search dashboard" }).click();
  await list.press("Shift+Enter");
  const diff = page.getByRole("dialog", { name: "Review files of pull request 42" });
  await expect(diff).toBeVisible();
  await diff.getByRole("button", { name: "Open PR !42 in browser" }).press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-opened", /\/pullrequest\/42$/);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(diff).toBeHidden();
});

test("a completed work item PR opens in the diff or browser", async ({ page }) => {
  await page.keyboard.press("Control+k");
  const input = page.getByRole("dialog", { name: "Command palette" }).getByRole("combobox");
  await input.fill("#123");
  await page.getByRole("option", { name: /#123 Validate onboarding/ }).click();
  const link = page.getByRole("button", { name: /!9001/ });
  await expect(link).toBeVisible();
  await link.press("Enter");
  const diff = page.getByRole("dialog", { name: "Review files of pull request 9001" });
  await expect(diff).toBeVisible();
  await diff.getByRole("button", { name: "Back", exact: true }).click();
  await expect(link).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-opened", /\/pullrequest\/9001$/);
});

test("recently viewed PRs reopen the diff", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("azdodeck:pullRequests:recent", JSON.stringify([{
    key: "contoso:azdo-dashboard:42", organizationId: "contoso", repositoryId: "azdo-dashboard",
    repositoryName: "azdo-dashboard", pullRequestId: 42, title: "Recent PR", viewedAt: new Date().toISOString(),
  }])));
  await page.getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Search", exact: true }).first().click();
  await page.locator("[data-history-row]").filter({ hasText: "Recent PR" }).press("Enter");
  await expect(page.getByRole("dialog", { name: "Review files of pull request 42" })).toBeVisible();
});
