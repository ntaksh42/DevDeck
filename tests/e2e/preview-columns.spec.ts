import { expect, test, type Locator, type Page } from "@playwright/test";

const wide = { width: 1920, height: 900 };
const narrow = { width: 1280, height: 860 };

async function openView(page: Page, key: string) {
  await page.setViewportSize(wide);
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
  if (key !== "r") {
    await page.keyboard.press("g");
    await page.keyboard.press(key);
  }
}

async function expectColumns(left: Locator, right: Locator) {
  await expect(left).toBeVisible();
  await expect(right).toBeVisible();
  await expect.poll(async () => {
    const a = await left.boundingBox();
    const b = await right.boundingBox();
    return !!a && !!b && a.x + a.width < b.x && Math.abs(a.y - b.y) < 5;
  }).toBe(true);
}

test("Inbox moves the facts beside or above the conversation and preserves the reply draft", async ({ page }) => {
  await openView(page, "i");
  const card = page.getByRole("region", { name: "Context" });
  const mainColumn = page.getByRole("region", { name: "Description" }).locator("..");
  const branch = page.getByText(/dashboard-loading/);
  await expectColumns(mainColumn, page.getByRole("complementary", { name: "Details" }));
  await page.getByRole("button", { name: /^Reply to / }).click();
  const draft = page.getByPlaceholder(/^Reply to /);
  await draft.fill("Keep this text");
  await page.setViewportSize({ width: 1000, height: 860 });
  await expect(page.getByRole("complementary", { name: "Details" })).toHaveCount(0);
  await expect.poll(async () => (await branch.boundingBox())!.y < (await card.boundingBox())!.y).toBe(true);
  await expect(draft).toHaveValue("Keep this text");
  await page.setViewportSize(wide);
  await expectColumns(mainColumn, page.getByRole("complementary", { name: "Details" }));
  await expect(draft).toHaveValue("Keep this text");
});

test("Pipelines shows the selected log beside the timeline and respects manual wrapping", async ({ page }) => {
  await openView(page, "p");
  await page.locator("[data-board-header]").filter({ hasText: "CI" }).press("Enter");
  await page.getByRole("row", { name: /Failed 20260613\.4/ }).click();
  await page.keyboard.press("Enter");
  const timeline = page.getByRole("heading", { name: "Timeline", exact: true });
  const log = page.getByRole("heading", { name: /Log — Push to registry/ });
  await expectColumns(timeline, log);
  const wrap = page.getByTitle("Wrap long lines (W)");
  await expect(wrap).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Log output").press("w");
  await expect(wrap).toHaveAttribute("aria-pressed", "false");
  await page.setViewportSize(narrow);
  await expect.poll(async () => (await log.boundingBox())!.y - (await timeline.boundingBox())!.y).toBeGreaterThan(30);
  await page.setViewportSize(wide);
  await expectColumns(timeline, log);
  await expect(wrap).toHaveAttribute("aria-pressed", "false");
});
