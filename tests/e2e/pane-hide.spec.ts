import { expect, test, type Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
});

function paneHeight(page: Page, title: string) {
  return page.evaluate(
    (name) =>
      [...document.querySelectorAll(".dv-groupview")]
        .find((group) => group.querySelector(".dv-tab")?.textContent?.startsWith(name))
        ?.getBoundingClientRect().height ?? 0,
    title,
  );
}

async function stack(page: Page, title: string, menuItem: string) {
  await page.locator(".dv-tab", { hasText: title }).click();
  await page.getByRole("button", { name: new RegExp(`^Move ${title}.*panel$`) }).click();
  await page.getByRole("menuitem", { name: menuItem }).click();
}

test("Hide folds a stacked Result pane, survives a row change and a reload, and r reopens it", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Hide Result pane" })).toHaveCount(0);
  const grid = page.getByRole("grid", { name: "My review pull requests" });
  await grid.getByText("Add rate limiting middleware").click();
  await stack(page, "Result", "Split below Reviews");
  await expect.poll(() => paneHeight(page, "Result")).toBeGreaterThan(100);
  const before = await paneHeight(page, "Result");

  const hide = page.getByRole("button", { name: "Hide Result pane" });
  await hide.press("Enter");
  await expect.poll(() => paneHeight(page, "Result")).toBeLessThan(40);
  const show = page.getByRole("button", { name: "Show Result pane" });
  await expect(show).toBeFocused();

  await grid.getByText("Approved by you").click();
  await grid.getByRole("row").filter({ hasText: "Add OpenTelemetry" }).click();
  await page.waitForTimeout(500);
  expect(await paneHeight(page, "Result")).toBeLessThan(40);
  await page.reload();
  await grid.getByText("Add rate limiting middleware").click();
  await expect(show).toBeVisible();
  expect(await paneHeight(page, "Result")).toBeLessThan(40);

  await grid.getByRole("row").filter({ hasText: "Add rate limiting middleware" }).press("r");
  await expect.poll(async () => Math.abs((await paneHeight(page, "Result")) - before)).toBeLessThan(3);
  await expect(hide).toBeVisible();
});

for (const view of [
  { name: "My Work Items", key: "w", list: "Work items", pane: "Preview" },
  { name: "Inbox", key: "i", list: "Items", pane: "Conversation" },
  { name: "Pipelines", key: "p", list: "Watched pipelines", pane: "Preview" },
]) {
  test(`${view.name}: a stacked ${view.pane} has the same Hide and Show`, async ({ page }) => {
    await page.keyboard.press("g");
    await page.keyboard.press(view.key);
    await page.locator(".dv-tab", { hasText: view.list }).waitFor();
    await expect(page.getByRole("button", { name: `Hide ${view.pane} pane` })).toHaveCount(0);
    await stack(page, view.pane, `Split below ${view.list}`);
    await page.getByRole("button", { name: `Hide ${view.pane} pane` }).press("Enter");
    await expect.poll(() => paneHeight(page, view.pane)).toBeLessThan(40);
    // Moving through the list leaves it folded.
    await page.keyboard.press("Control+g");
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(500);
    expect(await paneHeight(page, view.pane)).toBeLessThan(40);
    await page.getByRole("button", { name: `Show ${view.pane} pane` }).press("Enter");
    await expect.poll(() => paneHeight(page, view.pane)).toBeGreaterThan(100);
  });
}

test("moving focus to a hidden preview opens it", async ({ page }) => {
  await page.keyboard.press("g");
  await page.keyboard.press("w");
  await page.locator("[data-primary-preview='true']:visible").first().waitFor();
  await stack(page, "Preview", "Split below Work items");
  await page.getByRole("button", { name: "Hide Preview pane" }).click();
  await expect.poll(() => paneHeight(page, "Preview")).toBeLessThan(40);
  await page.locator("[data-primary-grid='true'] [aria-selected='true']").first().focus();
  await page.keyboard.press("Control+p");
  await expect.poll(() => paneHeight(page, "Preview")).toBeGreaterThan(100);
  await expect(page.locator("[data-focus-pane='preview'] [data-primary-preview='true']")).toBeFocused();

  // So does an editor asked for from the command palette.
  await page.getByRole("button", { name: "Hide Preview pane" }).click();
  await expect.poll(() => paneHeight(page, "Preview")).toBeLessThan(40);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Change selected work item state");
  await page.keyboard.press("Enter");
  await expect.poll(() => paneHeight(page, "Preview")).toBeGreaterThan(100);
});

test("Space on an Inbox row opens a hidden Conversation", async ({ page }) => {
  await page.keyboard.press("g");
  await page.keyboard.press("i");
  await page.locator(".dv-tab", { hasText: "Items" }).waitFor();
  await stack(page, "Conversation", "Split below Items");
  await page.getByRole("button", { name: "Hide Conversation pane" }).click();
  await expect.poll(() => paneHeight(page, "Conversation")).toBeLessThan(40);
  await page.keyboard.press("Control+g");
  await page.keyboard.press("Space");
  await expect.poll(() => paneHeight(page, "Conversation")).toBeGreaterThan(100);
});

test("A on an Inbox work item opens a hidden Conversation with the assignee list", async ({ page }) => {
  await page.keyboard.press("g");
  await page.keyboard.press("i");
  await page.locator(".dv-tab", { hasText: "Items" }).waitFor();
  await stack(page, "Conversation", "Split below Items");
  const row = page.getByRole("listbox", { name: "Inbox items" }).getByRole("option").filter({ hasText: "#118 " });
  await row.click();
  await expect(page.getByRole("button", { name: "Change assignee" })).toBeVisible();
  await page.getByRole("button", { name: "Hide Conversation pane" }).click();
  await expect.poll(() => paneHeight(page, "Conversation")).toBeLessThan(40);
  await row.focus();
  await page.keyboard.press("a");
  await expect.poll(() => paneHeight(page, "Conversation")).toBeGreaterThan(100);
  await expect(page.getByPlaceholder("Search assignee…")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
});

test("the last pane open in a column stays open, and Enter on a row opens a hidden Conversation", async ({ page }) => {
  await stack(page, "Result", "Split below Reviews");
  await stack(page, "Conversation", "Split left of Reviews");
  await stack(page, "Result", "Split below Conversation");
  await stack(page, "Work Items", "Split below Conversation");
  const linked = page.getByRole("button", { name: /linked work items$/ });
  if ((await linked.getAttribute("aria-expanded")) === "false") await linked.click();
  await page.getByRole("button", { name: "Hide Conversation pane" }).click();
  await page.getByRole("button", { name: "Hide Result pane" }).click();
  await expect.poll(() => paneHeight(page, "Conversation")).toBeLessThan(40);
  await expect.poll(() => paneHeight(page, "Result")).toBeLessThan(40);

  await linked.click();
  await expect.poll(() => paneHeight(page, "Result")).toBeGreaterThan(100);
  expect(await paneHeight(page, "Conversation")).toBeLessThan(40);
  await expect(page.getByRole("button", { name: "Hide Result pane" })).toHaveCount(0);

  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).first().press("Enter");
  await expect.poll(() => paneHeight(page, "Conversation")).toBeGreaterThan(100);
  await expect(page.locator("[data-focus-pane='review'] [data-primary-preview='true']")).toBeFocused();
});
