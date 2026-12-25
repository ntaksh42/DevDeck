import { expect, test } from "@playwright/test";

for (const scale of [90, 125]) {
  for (const allFiles of [false, true]) {
    test(`moves the lines of ${allFiles ? "all files" : "one file"} as far as the scrolling at a UI scale of ${scale}%`, async ({ page }) => {
      await page.addInitScript(([scale, allFiles]) => {
        localStorage.setItem("azdodeck:uiScale", String(scale));
        localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 3, allFiles }));
      }, [scale, allFiles] as const);
      await page.route("**/demo/prReview.ts*", async (route) => {
        const response = await route.fetch();
        const body = (await response.text()).replace(/function demoPrFileDiff\(input\)\s*\{/, `$&
          if (input) {
            const text = (edit) => Array.from({length: 2000}, (_, i) => (edit && i % 40 === 20 ? "edited " : "line ") + i).join("\\n");
            return {filePath: input.filePath, baseContent: text(false), targetContent: text(true), baseUnavailableReason: null, targetUnavailableReason: null};
          }`);
        await route.fulfill({ response, body });
      });
      await page.goto("/");
      await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
      await page.keyboard.press("v");
      const pane = page.locator("[data-diff-scroll]");
      await page.locator("[data-diff-file]").filter({ hasText: /\.tsx?/ }).first().click();
      await expect(pane.locator("[data-diff-line]").first()).toBeVisible();
      await page.waitForTimeout(500);
      const drift = await pane.evaluate(async (el, zoom) => {
        const paint = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        const top = el.getBoundingClientRect().top;
        let worst = 0;
        for (const step of [200, -200]) {
          for (let i = 0; i < 60; i++) {
            const row = [...el.querySelectorAll("[data-diff-line]")].find((r) => r.getBoundingClientRect().top > top + 300);
            if (!row) throw Error("blank viewport");
            const before = row.getBoundingClientRect().top;
            el.scrollTop += step;
            await paint();
            if (!row.isConnected) throw Error("visible row unmounted");
            worst = Math.max(worst, Math.abs(row.getBoundingClientRect().top - before + step * zoom));
          }
        }
        return worst;
      }, scale / 100);
      expect(drift).toBeLessThanOrEqual(1);
    });
  }
}
