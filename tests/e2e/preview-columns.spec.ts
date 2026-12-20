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

test("PR keeps discussion beside details and stacks it below on resize", async ({ page }) => {
  await openView(page, "r");
  const panel = page.locator('[data-focus-pane="review"] [data-primary-preview="true"]');
  const description = panel.getByRole("heading", { name: "Description", exact: true });
  const comments = panel.getByRole("heading", { name: /^Comments/ });
  // The unmet merge requirements lead the details column.
  const requirements = panel.getByRole("heading", { name: /^Merge requirements/ });
  await expectColumns(requirements, comments);
  await expect(description).toBeVisible();
  const button = panel.getByRole("button", { name: /^Changed files/ });
  await button.press("Enter");
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await page.setViewportSize(narrow);
  await expect.poll(async () => (await comments.boundingBox())!.y - (await description.boundingBox())!.y).toBeGreaterThan(30);
  await expect(button).toHaveAttribute("aria-expanded", "true");
});

test("Inbox preserves the reply draft when preview width changes", async ({ page }) => {
  await openView(page, "i");
  const insight = page.getByRole("heading", { name: "Insight", exact: true });
  const thread = page.getByRole("heading", { name: "Thread", exact: true });
  await expectColumns(insight, thread);
  await page.getByRole("button", { name: "Reply…", exact: true }).press("Enter");
  const draft = page.getByPlaceholder("Reply…", { exact: true });
  await draft.fill("Keep this text");
  await page.setViewportSize(narrow);
  await expect(insight).toHaveCount(0);
  await expect(draft).toHaveValue("Keep this text");
  await page.setViewportSize(wide);
  await expectColumns(insight, thread);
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
