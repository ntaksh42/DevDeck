import { expect, test, type Page } from "@playwright/test";

async function openInbox(page: Page) {
  await page.goto("/");
  await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
  return page.getByRole("listbox", { name: "Inbox items" });
}

for (const [name, width] of [["wide", 1600], ["narrow", 1000]] as const) {
  test(`a work item mention shows what it is about and the item it names (${name})`, async ({ page }, info) => {
    const list = await openInbox(page);
    await page.setViewportSize({ width, height: 900 });
    await list.getByRole("option").filter({ hasText: "#123 " }).click();
    const description = page.getByRole("region", { name: "Description" });
    await expect(description.getByText(/Fetch detail fields/)).toBeVisible();
    const card = page.getByRole("list", { name: "Work items in this comment" }).getByRole("button", { name: /#118/ });
    await expect(card).toContainText(" · ");
    await page.screenshot({ path: info.outputPath(`work-item-${name}.png`) });
    await page.keyboard.press("d");
    await expect(description.getByRole("button", { name: /Show less/ })).toBeVisible();
    await expect(page.frameLocator('iframe[title="Description"]').getByText(/Fetch detail fields/)).toBeVisible();
    await page.keyboard.press("d");
    await expect(description.getByRole("button", { name: /Show full description/ })).toBeVisible();
    await card.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog").getByText(/118/).first()).toBeVisible();
  });

  test(`Shift+Enter opens the diff at the comment (${name})`, async ({ page }, info) => {
    const list = await openInbox(page);
    await page.setViewportSize({ width, height: 900 });
    await list.getByRole("option").filter({ hasText: "!42 Add pull request search dashboard" }).click();
    await expect(page.getByRole("button", { name: /^Open diff/ })).toBeInViewport({ ratio: 1 });
    await expect(page.locator('[data-commented-line="true"]')).toBeVisible();
    await page.screenshot({ path: info.outputPath(`pull-request-${name}.png`) });
    await page.keyboard.press("Shift+Enter");
    const diff = page.getByRole("dialog", { name: "Review files of pull request 42" });
    await expect(diff.getByText("options.refreshIntervalMs ?? 30000").first()).toBeInViewport();
    await page.screenshot({ path: info.outputPath(`diff-${name}.png`) });
  });
}
