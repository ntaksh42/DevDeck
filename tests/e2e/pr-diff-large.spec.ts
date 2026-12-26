import { expect, test, type Page } from "@playwright/test";

/** Opens a review of 40 files of different lengths, each file `lines` long at most. */
async function openLargeReview(page: Page) {
  await page.route("**/demo/prReview.ts*", async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(/function demoPrFilesFor\([^)]*\)\s*\{/, `$&
        return Array.from({length: 40}, (_, i) => ({path: "/src/file" + String(i).padStart(2, "0") + ".ts", changeType: "edit", originalPath: null}));`)
      .replace(/function demoPrFileDiff\(input\)\s*\{/, `$&
        if (input.filePath.endsWith("file30.ts")) return {filePath: input.filePath, baseContent: "", targetContent: "", baseUnavailableReason: null, targetUnavailableReason: null};
        const at = Number(input.filePath.match(/(\\d+)\\.ts/)[1]);
        const text = (mark) => Array.from({length: at === 20 ? 3000 : 100 + at * 10}, (_, i) => i % 40 === 5 ? mark + i : "line " + i).join("\\n");
        return {filePath: input.filePath, baseContent: text("old "), targetContent: text("new "), baseUnavailableReason: null, targetUnavailableReason: null};`);
    await route.fulfill({ response, body });
  });
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  await page.keyboard.press("v");
  const review = page.getByRole("dialog", { name: /Review files of pull request/ });
  await review.locator('[data-diff-file="/src/file20.ts"]').click();
  await review.focus();
  const pane = page.locator("[data-diff-scroll]");
  // Only this file is so long: the others have the same first lines, and the keys would go to the one shown before.
  await expect.poll(() => pane.evaluate((el) => el.scrollHeight)).toBeGreaterThan(20_000);
  await expect(pane).toContainText("new 5");
  return { review, pane };
}

test("comes back from the overview to the place left", async ({ page }) => {
  const { review, pane } = await openLargeReview(page);
  for (let step = 0; step < 6; step += 1) await page.keyboard.press("n");
  await expect.poll(() => pane.evaluate((el) => el.scrollTop)).toBeGreaterThan(500);
  const left = await pane.evaluate((el) => el.scrollTop);
  await page.keyboard.press("Alt+o");
  await expect(review.getByRole("region", { name: "Overview" })).toBeFocused();
  await expect(pane).toBeHidden();
  await page.keyboard.press("Alt+o");
  await expect(pane).toBeVisible();
  expect(await pane.evaluate((el) => el.scrollTop)).toBe(left);
});

test("keeps the line being read when all files are put on one page, while the files above it are drawn", async ({ page }) => {
  const { pane } = await openLargeReview(page);
  await page.keyboard.press("n");
  await page.keyboard.press("n");
  await page.keyboard.press("a");
  const read = pane.locator('[data-diff-section="/src/file20.ts"]').getByText("new 85", { exact: true });
  await expect(read).toBeInViewport();
  // The files above are read and drawn one after another, each taller than the space kept for it.
  await expect(pane.locator('[data-diff-section="/src/file19.ts"]')).toContainText("new 285");
  await page.waitForTimeout(800);
  await expect(read).toBeInViewport();
  await page.keyboard.press("a");
  await expect(pane.locator("[data-diff-section]")).toHaveCount(0);
  await expect(pane.getByText("new 85", { exact: true })).toBeInViewport();
});

test("stays on a file without lines when all files are put on one page", async ({ page }) => {
  const { review, pane } = await openLargeReview(page);
  await review.locator('[data-diff-file="/src/file30.ts"]').click();
  await expect(pane.locator("[data-diff-line]")).toHaveCount(0);
  await page.keyboard.press("a");
  await expect(pane.locator('[data-diff-section="/src/file30.ts"]')).toBeInViewport();
  await page.waitForTimeout(800);
  await expect(pane.locator('[data-diff-section="/src/file30.ts"]')).toBeInViewport();
});

test("a comment being written keeps the keys and its caret while the reader looks elsewhere in a long file", async ({ page }) => {
  const { pane } = await openLargeReview(page);
  await page.keyboard.press("c");
  const box = pane.locator("textarea");
  await expect(box).toBeFocused();
  await page.keyboard.type("draft");
  await pane.evaluate((el) => { el.scrollTop = 20_000; });
  await expect(pane.locator('[data-diff-line="0"]')).toHaveCount(0);
  await expect(box).toBeFocused();
  await page.keyboard.type(" goes on");
  await expect(box).toHaveValue("draft goes on");
  await expect(box).toBeInViewport();
});
