import { expect, test } from "@playwright/test";

// The tests that look at every frame take long on a busy machine.
test.describe.configure({ timeout: 60_000 });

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

test("zooms the diff pane with Ctrl+wheel and Ctrl+= / - / 0 without changing UI scale", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  await page.keyboard.press("v");
  const pane = page.locator("[data-diff-scroll]");
  await expect(pane.locator("[data-diff-line]").first()).toBeVisible();

  await pane.hover();
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -100);
  await page.mouse.wheel(0, -100);
  await page.keyboard.up("Control");

  await expect(pane).toHaveCSS("zoom", "1.2");
  expect(await page.evaluate(() => localStorage.getItem("azdodeck:uiScale"))).toBeNull();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("prDiffReviewPrefs") ?? "{}").zoom)).toBe(1.2);

  await page.keyboard.press("Control+-");
  await expect(pane).toHaveCSS("zoom", "1.1");

  await page.keyboard.press("Control+=");
  await expect(pane).toHaveCSS("zoom", "1.2");

  await page.keyboard.press("Control+0");
  await expect(pane).toHaveCSS("zoom", "1");

  // The "+" key of a Japanese layout without Shift: it types ";" but keeps the plus key code.
  const cdp = await page.context().newCDPSession(page);
  const plusKey = { key: ";", code: "Semicolon", windowsVirtualKeyCode: 187, modifiers: 2 };
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...plusKey });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...plusKey });
  await expect(pane).toHaveCSS("zoom", "1.1");
  expect(await page.evaluate(() => localStorage.getItem("azdodeck:uiScale"))).toBeNull();
});

test("keeps diff lines aligned with scrolling while zoomed via Ctrl+wheel", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 3, zoom: 1.3 }));
  });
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
  await expect(pane).toHaveCSS("zoom", "1.3");
  await page.waitForTimeout(500);
  const drift = await pane.evaluate(async (el) => {
    const paint = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const top = el.getBoundingClientRect().top;
    let worst = 0;
    for (const step of [200, -200]) {
      for (let i = 0; i < 40; i++) {
        const row = [...el.querySelectorAll("[data-diff-line]")].find((r) => r.getBoundingClientRect().top > top + 300);
        if (!row) throw Error("blank viewport");
        const before = row.getBoundingClientRect().top;
        el.scrollTop += step;
        await paint();
        if (!row.isConnected) throw Error("visible row unmounted");
        worst = Math.max(worst, Math.abs(row.getBoundingClientRect().top - before + step * 1.3));
      }
    }
    return worst;
  });
  expect(drift).toBeLessThanOrEqual(1);
});
