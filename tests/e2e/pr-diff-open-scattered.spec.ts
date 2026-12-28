import { expect, test, type Page } from "@playwright/test";

test.describe.configure({ timeout: 60_000 });

/** Opens one long file; `lines` is source text for a function from "old" or "new" to its lines. */
async function openFile(page: Page, lines: string) {
  await page.addInitScript(() => {
    localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 3, split: true, fullFile: true }));
    // React's development build logs every drawn component to the profiler, which stops a large diff for seconds.
    Object.defineProperty(console, "timeStamp", { value: undefined });
  });
  await page.route("**/demo/prReview.ts*", async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(/function demoPrFilesFor\([^)]*\)\s*\{/, `$& return [{ path: "/src/long.ts", changeType: "edit", originalPath: null }];`)
      .replace(/function demoPrFileDiff\(input\)\s*\{/, `$&
        const lines = ${lines};
        return { filePath: input.filePath, baseContent: lines("old").join("\\n"), targetContent: lines("new").join("\\n"),
          baseUnavailableReason: null, targetUnavailableReason: null };`);
    await route.fulfill({ response, body });
  });
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  await page.keyboard.press("v");
  const pane = page.locator("[data-diff-scroll]");
  await expect(pane.locator("[data-diff-line]").first()).toBeVisible({ timeout: 30_000 });
  return pane;
}

test("a long file changed in thousands of places does not stop the window", async ({ page }) => {
  const pane = await openFile(page, `(word) => Array.from({ length: 50000 }, (_, i) => (i % 4 === 2 ? word : "line") + i + " = call(" + i % 997 + ");")`);
  // One mark for each of the 12,500 changes took seconds to lay out after every step below.
  const marks = page.locator("[data-diff-overview] [data-lane] span");
  expect(await marks.count()).toBeGreaterThan(0);
  expect(await marks.count()).toBeLessThanOrEqual(1200);
  await page.keyboard.press("d");
  await expect(pane.locator("[data-diff-clip]").first()).toBeHidden();
  await page.keyboard.press("Control+End");
  await expect(pane.locator("[data-diff-cursor]").last()).toContainText("line49999");
});

test("a long file of repeated lines in another order opens", async ({ page }) => {
  // Compared in full it takes minutes, all that time without a line on screen.
  const pane = await openFile(page, `(word) => {
    let seed = word === "old" ? 7 : 11;
    return Array.from({ length: 20000 }, () => "statement " + ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16) % 40 + ";");
  }`);
  await page.keyboard.press("ArrowDown");
  await expect(pane.locator("[data-diff-cursor]").last()).toContainText("statement");
});
