import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1800, height: 950 } });
test.setTimeout(120_000);

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByRole("complementary").first().getByRole("button", { name: /^My Pull Requests\b/ }).click();
  await page.getByRole("grid", { name: "My pull requests" }).getByRole("row", { selected: true }).first().focus();
});

test("authored PRs open linked work, detect overlaps and request a batch review", async ({ page }) => {
  const grid = page.getByRole("grid", { name: "My pull requests" });
  await page.keyboard.press("t");
  const items = page.getByRole("radiogroup", { name: "Linked work items" }).getByRole("radio");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(grid.getByRole("row").first()).toBeFocused();
  await page.keyboard.press("Shift+ArrowDown");
  await expect(grid.getByRole("row", { selected: true })).toHaveCount(2);
  await expect(page.getByText(/Conflict risk:|2 PRs selected, no overlapping files/)).toBeVisible();
  await page.keyboard.press("i");
  const dialog = page.getByRole("dialog", { name: /Request a review of 2 PRs/ });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(grid.getByRole("row").nth(1)).toBeFocused();
  await page.keyboard.press("i");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText(/Review requested for 2 PRs/)).toBeVisible();
});

test("the folded Work Items dock holds nothing until it is opened, then keeps an unsent comment", async ({ page }) => {
  const dock = page.locator("[data-linked-work-items]");
  await expect(page.getByRole("button", { name: "Show linked work items" })).toContainText("(3)");
  await expect(dock).toHaveCount(0);
  await page.keyboard.press("t");
  const comment = dock.getByRole("textbox", { name: "Comment", exact: true });
  await comment.fill("not sent yet");
  await page.getByRole("button", { name: "Hide linked work items" }).press("Enter");
  await page.getByRole("button", { name: "Show linked work items" }).press("Enter");
  await expect(comment).toHaveValue("not sent yet");
});

test("authored list supports grouping, draft toggle, filters, done and snooze", async ({ page }) => {
  const rows = page.getByRole("grid", { name: "My pull requests" }).getByRole("row");
  await page.keyboard.press("b");
  await expect(page.getByRole("combobox", { name: "Group pull requests by" })).toHaveValue("repository");
  await page.keyboard.press("d");
  await expect(rows).toHaveCount(1);
  const filter = page.getByRole("button", { name: "Filter by Repository" });
  await filter.press("Enter");
  await expect(page.getByPlaceholder("Search…", { exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(filter).toBeFocused();
  await rows.first().press("e");
  await expect(rows).toHaveCount(0);
  await page.getByRole("button", { name: "Done 1" }).click();
  await rows.first().press("e");
  await page.getByRole("button", { name: "Done 0" }).click();
  await rows.first().press("z");
  await expect(page.getByRole("menu", { name: "Snooze until" })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(0);
  await page.getByRole("button", { name: "Snoozed 1" }).click();
  await page.getByRole("button", { name: "Unsnooze", exact: true }).click();
  await page.getByRole("button", { name: "Snoozed 0" }).click();
  await expect(rows).toHaveCount(1);
});

test("authored PR vote and Result shortcuts act on the current row", async ({ page }) => {
  const row = page.getByRole("grid", { name: "My pull requests" }).getByRole("row", { selected: true });
  await row.press("a");
  await expect(page.getByText("Voted: Approve", { exact: true })).toBeVisible();
  await row.press("0");
  await expect(page.getByText("Voted: No vote", { exact: true })).toBeVisible();
  await row.press("r");
  await expect(page.getByRole("tab", { name: /Result/, selected: true })).toBeVisible();
});
