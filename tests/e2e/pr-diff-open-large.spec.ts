import { expect, test, type Page } from "@playwright/test";

test.describe.configure({ timeout: 60_000 });

async function openReview(page: Page, files: number, lines: number, dense = false, repeated = false) {
  await page.addInitScript(() => {
    localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 3, split: true, fullFile: true, wrapLines: false }));
    new PerformanceObserver((list) => {
      const root = document.documentElement;
      for (const task of list.getEntries()) {
        if (!root.dataset.opened || task.startTime < Number(root.dataset.opened)) continue;
        root.dataset.blocked = String(Number(root.dataset.blocked ?? 0) + task.duration);
        root.dataset.longest = String(Math.max(Number(root.dataset.longest ?? 0), task.duration));
      }
    }).observe({ type: "longtask" });
    // Count synchronous text measurements between paints. Wall-clock limits alone
    // are unreliable on shared CI runners.
    let count = 0;
    const measure = CanvasRenderingContext2D.prototype.measureText;
    CanvasRenderingContext2D.prototype.measureText = function (text) {
      if (/[日本語]/.test(text)) count++;
      return measure.call(this, text);
    };
    const sample = () => {
      const root = document.documentElement;
      root.dataset.peakWidths = String(Math.max(Number(root.dataset.peakWidths ?? 0), count));
      count = 0;
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await page.route("**/demo/prReview.ts*", async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(/function demoPrFilesFor\([^)]*\)\s*\{/, `$&
        return Array.from({ length: ${files} }, (_, i) => ({
          path: "/src/f" + String(i).padStart(5, "0") + ".ts", changeType: "edit", originalPath: null
        }));`)
      .replace(/function demoPrFileDiff\(input\)\s*\{/, `$&
        // Few distinct lines in another order: the slowest kind of file to compare.
        const shuffled = (step) => Array.from({ length: ${lines} }, (_, i) => "line" + i * i * step % 41 + " value").join("\\n");
        if (${repeated}) return { filePath: input.filePath, baseContent: "line0\\nline1\\n" + shuffled(7),
          targetContent: "line0\\nline1\\n" + shuffled(11) + input.filePath, baseUnavailableReason: null, targetUnavailableReason: null };
        const text = (word) => Array.from({ length: ${lines} }, (_, i) =>
          ${dense ? '(i % 201 === 200 ? "line" : word) + i + " const a = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]; ".repeat(28)' :
            '(i === 0 ? word : "line") + i + " 日本語の説明" + (i === 29999 ? "日本語".repeat(80) + " needle" : "")'}
        ).join("\\n");
        return { filePath: input.filePath, baseContent: text("old"), targetContent: text("new"),
          baseUnavailableReason: null, targetUnavailableReason: null };`);
    await route.fulfill({ response, body });
  });
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  await page.evaluate(() => { document.documentElement.dataset.opened = String(performance.now()); });
  await page.keyboard.press("v");
  const pane = page.locator("[data-diff-scroll]");
  const cursor = pane.locator("[data-diff-cursor]").last();
  await expect(pane.locator("[data-diff-line]").first()).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press("ArrowDown");
  await expect(cursor).toContainText(repeated ? "line" : dense ? /(?:old|new)1 / : "line1");
  return pane;
}

test("opening repeated 200-line rewrites does not block keyboard input for seconds", async ({ page }) => {
  await openReview(page, 1, 2010, true);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-diff-scroll]")).toHaveCount(0);
  // Allow for slower CI hosts. The original single task ran for 15 seconds.
  const longest = await page.locator("html").getAttribute("data-longest");
  expect(Number(longest ?? 0)).toBeLessThan(4000);
});

test("opening a large Japanese diff leaves the keyboard responsive without measuring every line", async ({ page }) => {
  const pane = await openReview(page, 1, 30_000);
  await page.keyboard.press("Control+End");
  await expect(pane.locator("[data-diff-cursor]").last()).toContainText("needle");
  await page.keyboard.press("End");
  await expect.poll(() => pane.locator("[data-diff-caret]").evaluate((caret) => {
    const clip = caret.closest("[data-diff-clip]")!.getBoundingClientRect();
    const x = caret.getBoundingClientRect().left;
    return x >= clip.left && x <= clip.right + 1;
  })).toBe(true);
  expect(Number(await page.locator("html").getAttribute("data-peak-widths"))).toBeLessThan(500);
});

test("reading many mid-size files in the background does not keep the window busy", async ({ page }) => {
  await openReview(page, 12, 2200, false, true);
  await page.waitForTimeout(6000); // The background read goes on after the first file is shown.
  // Compared on the main thread, these files keep it busy for most of that time.
  expect(Number(await page.locator("html").getAttribute("data-blocked") ?? 0)).toBeLessThan(3000);
});

test("opening 3000 files only draws the visible part of the file tree and keeps keyboard navigation", async ({ page }) => {
  await openReview(page, 3000, 50);
  const files = page.locator("[data-diff-file]");
  expect(await files.count()).toBeLessThan(150);
  const filter = page.getByLabel("Filter files by path");
  await filter.press("ArrowUp");
  await expect(page.locator('[data-candidate] [data-diff-file="/src/f02999.ts"]')).toBeInViewport();
  await filter.press("ArrowDown");
  await expect(page.locator('[data-candidate] [data-diff-file="/src/f00000.ts"]')).toBeInViewport();
  await filter.press("Escape");
  await page.keyboard.press("Control+p");
  const input = page.getByRole("dialog", { name: "Go to file" }).locator("input");
  await input.fill("f02999");
  await page.keyboard.press("Enter");
  await expect(page.locator('[data-diff-file="/src/f02999.ts"][aria-current]')).toBeInViewport();
  await page.keyboard.press("k");
  await expect(page.locator('[data-diff-file="/src/f02998.ts"][aria-current]')).toBeInViewport();
});

test("keys keep working after the focused file row scrolls out of a long tree", async ({ page }) => {
  await openReview(page, 600, 50);
  await page.locator('[data-diff-file="/src/f00001.ts"]').click();
  await expect(page.locator('[data-diff-file="/src/f00001.ts"][aria-current]')).toBeVisible();
  await page.locator('[data-diff-file="/src/f00001.ts"]').focus();
  await page.getByRole("list", { name: "Changed files" }).evaluate((list) => { list.parentElement!.scrollTop = 9000; });
  await expect(page.locator('[data-diff-file="/src/f00001.ts"]')).toHaveCount(0);
  await page.keyboard.press("j");
  await expect(page.locator('[data-diff-file="/src/f00002.ts"][aria-current]')).toBeInViewport();
});

test("clearing a filter keeps the place in the file tree when the list becomes long again", async ({ page }) => {
  await openReview(page, 600, 50);
  const filter = page.getByLabel("Filter files by path");
  const list = page.getByRole("list", { name: "Changed files" });
  await filter.fill("zzz");
  await expect(list).toHaveCount(0);
  await filter.fill("f000");
  await expect(page.locator('[data-diff-file="/src/f00099.ts"]')).toBeAttached();
  await list.evaluate((el) => { el.parentElement!.scrollTop = 1500; });
  await filter.fill("");
  await expect.poll(() => list.evaluate((el) => el.parentElement!.scrollHeight)).toBeGreaterThan(10_000);
  await page.waitForTimeout(300);
  expect(await list.evaluate((el) => el.parentElement!.scrollTop)).toBeGreaterThan(1000);
});

test("reopening a file after switching layouts in another file restores the line in either direction", async ({ page }) => {
  const pane = await openReview(page, 2, 804, true);
  const cursor = pane.locator("[data-diff-cursor]").last();
  for (const split of [false, true]) {
    await page.keyboard.press("Control+End");
    await expect(cursor).toContainText("line803");
    await page.keyboard.press("j");
    await expect(page.locator('[data-diff-file="/src/f00001.ts"][aria-current]')).toBeVisible();
    await expect(pane.locator("[data-diff-line]").first()).toBeAttached();
    await page.keyboard.press("d");
    await expect(pane.locator("[data-diff-clip]").first()).toBeVisible({ visible: split });
    await page.keyboard.press("k");
    await expect(page.locator('[data-diff-file="/src/f00000.ts"][aria-current]')).toBeVisible();
    await expect(cursor).toContainText("line803");
    await expect(cursor).toBeInViewport();
  }
});
