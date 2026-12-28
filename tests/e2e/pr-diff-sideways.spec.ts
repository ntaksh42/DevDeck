import { expect, test, type Page } from "@playwright/test";

// Headless browsers hide scroll bars; here they have to take room, as in the app.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

/** Every edited file: 400 lines, the last with a match far to the right. The added file has long lines too. */
async function openLongFiles(page: Page, prefs: object, glyph = " word") {
  await page.addInitScript((prefs) => localStorage.setItem("prDiffReviewPrefs", JSON.stringify(prefs)), { version: 3, ...prefs });
  await page.route("**/demo/prReview.ts*", async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(/const files = \[/, `const files = [{path: "/bulk/a.ts", changeType: "edit", originalPath: null}, {path: "/bulk/b.ts", changeType: "add", originalPath: null},`)
      .replace(/function demoPrFileDiff\(input\)\s*\{/, `$&
        if (input?.filePath.startsWith("/bulk/")) {
          const text = (word) => Array.from({length: 400}, (_, i) => "line " + i + (i % 9 ? "" : " " + word) + (i === 399 ? ${JSON.stringify(glyph)}.repeat(${glyph === " word" ? 100 : 400}) + " needle" : "")).join("\\n");
          return {filePath: input.filePath, baseContent: input.filePath.endsWith("b.ts") ? "" : text("old"), targetContent: text("new"), baseUnavailableReason: null, targetUnavailableReason: null};
        }`);
    await route.fulfill({ response, body });
  });
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  await page.keyboard.press("v");
  const pane = page.locator("[data-diff-scroll]");
  await page.locator('[data-diff-file="/bulk/a.ts"]').click();
  await expect(pane.locator("[data-diff-line]").first()).toBeVisible();
  await page.getByRole("dialog", { name: /Review files/ }).focus();
  return pane;
}

test("the sideways bar never covers the cursor, and a hit on a line not drawn yet is shown", async ({ page }) => {
  const pane = await openLongFiles(page, { split: true, fullFile: true });
  const bar = pane.getByRole("group", { name: "Scroll code sideways" });
  expect(await bar.evaluate((el) => el.offsetHeight)).toBeGreaterThan(5);
  for (let i = 0; i < 70; i++) await page.keyboard.press("ArrowDown");
  const covered = (what: string) => pane.evaluate((el, what) => {
    const shown = [...el.querySelectorAll(what)].pop()!.getBoundingClientRect();
    return shown.bottom - el.querySelector('[aria-label="Scroll code sideways"]')!.getBoundingClientRect().top;
  }, what);
  expect(await covered('[data-diff-cursor="true"]')).toBeLessThanOrEqual(0.5);
  await page.keyboard.press("c");
  await expect(pane.locator("[data-diff-composer]")).toBeInViewport();
  await expect.poll(() => covered("[data-diff-composer]")).toBeLessThanOrEqual(0.5);
  await page.keyboard.press("Escape");
  await expect(pane.locator("[data-diff-composer]")).toHaveCount(0);
  await page.keyboard.press("Control+f");
  await page.keyboard.type("needle");
  await expect.poll(() => bar.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await expect(pane.locator("mark[aria-current]").first()).toBeInViewport();
});

test("keys still work after the sideways bar goes away, and Shift + wheel moves the code", async ({ page }) => {
  const pane = await openLongFiles(page, { split: true, fullFile: true });
  const bar = pane.getByRole("group", { name: "Scroll code sideways" });
  await pane.locator("[data-diff-line]").nth(8).hover();
  await page.keyboard.down("Shift");
  await page.mouse.wheel(0, 200);
  await page.keyboard.up("Shift");
  await expect.poll(() => bar.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await bar.focus();
  await page.keyboard.press("d");
  await expect(bar).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: /Review files/ })).toBeFocused();
  await page.keyboard.press("d");
  await expect(bar).toHaveCount(1);
});

test("a long added file scrolls on its own on the page of all files", async ({ page }) => {
  const pane = await openLongFiles(page, { split: true, fullFile: true, allFiles: true });
  await page.locator('[data-diff-file="/bulk/b.ts"]').click();
  await expect(pane.locator('[data-diff-section="/bulk/b.ts"] [data-diff-line]').first()).toBeInViewport();
  await pane.evaluate((el) => { el.scrollTop += 6200; });
  await expect(pane.locator('[data-diff-section="/bulk/b.ts"]').getByText("needle")).toBeAttached();
  expect(await pane.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});

test("scrolls both sides of the split view sideways together, by keyboard and to a search hit", async ({ page }) => {
  await page.route("**/demo/prReview.ts*", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/function demoPrFileDiff\(input\)\s*\{/, `$&
      if (input) return {filePath: input.filePath, baseContent: "short\\n" + "word ".repeat(100) + "old needle", targetContent: "short\\n" + "word ".repeat(100) + "new needle", baseUnavailableReason: null, targetUnavailableReason: null};`);
    await route.fulfill({ response, body });
  });
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  await page.keyboard.press("v");
  const pane = page.locator("[data-diff-scroll]");
  const cells = pane.locator("[data-diff-clip] > [data-diff-code-line]").filter({ hasText: "needle" });
  await expect(cells).toHaveCount(2);
  const shifts = () => cells.evaluateAll((all) => all.map((cell) => Math.round(cell.getBoundingClientRect().left - cell.parentElement!.getBoundingClientRect().left)));
  expect(await shifts()).toEqual([0, 0]);
  const bar = pane.getByRole("group", { name: "Scroll code sideways" });
  await bar.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await shifts())[0]).toBeLessThan(0);
  await page.keyboard.press("End");
  // The end of the longest line can be reached on both sides.
  await expect.poll(() => cells.evaluateAll((all) => all.every((cell) => {
    const range = document.createRange();
    range.selectNodeContents(cell);
    return range.getBoundingClientRect().right <= cell.parentElement!.getBoundingClientRect().right + 1;
  }))).toBe(true);
  const [left, right] = await shifts();
  expect(left).toBe(right);
  await page.keyboard.press("Home");
  await expect.poll(shifts).toEqual([0, 0]);
  await page.getByRole("dialog", { name: /Review files/ }).focus();
  await page.keyboard.press("End");
  await expect.poll(async () => (await shifts())[0]).toBeLessThan(0);
  await page.keyboard.press("Home");
  await expect.poll(shifts).toEqual([0, 0]);
  await page.keyboard.press("Control+f");
  await page.keyboard.type("needle");
  await expect(pane.locator("mark[aria-current]").first()).toBeInViewport();
  await expect.poll(async () => (await shifts())[0]).toBeLessThan(0);
});

test("stays at the end of the page of all files when something above gets shorter", async ({ page }) => {
  const pane = await openLongFiles(page, { split: true, allFiles: true });
  const fromEnd = await pane.evaluate(async (el) => {
    const paint = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const extra = document.createElement("div");
    extra.style.height = "200px";
    el.querySelector("[data-diff-section]")!.prepend(extra);
    await paint();
    // Files are drawn on the way down, which moves the end.
    for (let i = 0; i < 10; i++) {
      el.scrollTop = el.scrollHeight;
      await paint();
    }
    extra.remove();
    await paint();
    return el.scrollHeight - el.clientHeight - el.scrollTop;
  });
  expect(fromEnd).toBeLessThanOrEqual(1);
});

for (const side of ["left", "right"] as const) {
  test(`a selection in the split view keeps to its ${side} half`, async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 3, split: true }));
    });
    await page.goto("/");
    await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
    await page.keyboard.press("v");
    const code = page.locator(`[data-diff-scroll] [data-diff-side="${side}"] .diff-code`);
    // Coloring replaces the text of each line, which would drop a selection being dragged.
    await expect(code.filter({ hasText: "return fetchData(" }).first().locator(".shiki-token").first()).toBeVisible();
    const signature = (await code.filter({ hasText: "export function loadDashboard(" }).boundingBox())!;
    const body = (await code.filter({ hasText: "return fetchData(" }).first().boundingBox())!;
    await page.mouse.move(signature.x + 6, signature.y + 5);
    await page.mouse.down();
    await page.mouse.move(body.x + 60, body.y + 5, { steps: 5 });
    await page.mouse.up();
    const text = await page.evaluate(() => window.getSelection()!.toString());
    expect(text.match(/function loadDashboard/g)).toHaveLength(1);
    expect(text.match(/refreshIntervalMs = /g)).toHaveLength(1);
    expect(text.includes("DashboardOptions")).toBe(side === "right");
  });
}

test("the buttons of a comment stay inside its card in a narrow split view", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 3, split: true }));
  });
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  await page.keyboard.press("v");
  await page.locator('[data-diff-file="/src/app/dashboard.ts"]').click();
  const reply = page.locator('[data-diff-scroll] [data-thread-reply="true"]').first();
  await expect(reply).toBeVisible();

  for (const width of [960, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const layout = await reply.evaluate((el) => {
      const card = el.closest(".rounded-md.border")!;
      const cardRect = card.getBoundingClientRect();
      const buttons = [...card.querySelectorAll("button")];
      const overflow = Math.max(...buttons.map((button) => button.getBoundingClientRect().right)) - cardRect.right;
      const likeRect = card.querySelector('button[aria-label="Like comment"], button[aria-label="Unlike comment"]')!.getBoundingClientRect();
      const activeRect = card.querySelector('button[aria-haspopup="listbox"]')!.getBoundingClientRect();
      const replyRect = el.getBoundingClientRect();
      const bodyRect = [...card.querySelectorAll("div")].find((d) => d.className.includes("pl-[26px]") && d.textContent?.includes("Could you add"))!.getBoundingClientRect();
      // Header controls stay aligned with the author row (not wrapped onto their own row).
      const headerControlDrift = Math.abs((activeRect.top + activeRect.height / 2) - (likeRect.top + likeRect.height / 2));
      // Reply sits either on the header row or cleanly below the comment body — never between them.
      const replyInHeader = replyRect.bottom <= bodyRect.top + 4;
      const replyBelowBody = replyRect.top >= bodyRect.bottom - 2;
      return { overflow, headerControlDrift, replyInHeader, replyBelowBody };
    });
    expect(layout.overflow).toBeLessThanOrEqual(0);
    expect(layout.headerControlDrift).toBeLessThanOrEqual(6);
    expect(layout.replyInHeader || layout.replyBelowBody).toBe(true);
  }
});

for (const glyph of ["→", "\u1100"]) {
  test("split End reveals the actual last word after " + glyph, async ({ page }) => {
    const pane = await openLongFiles(page, { split: true, fullFile: true }, glyph);
    await page.keyboard.press("Control+End");
    const bar = pane.getByRole("group", { name: "Scroll code sideways" });
    await bar.focus();
    await bar.press("End");
    await expect.poll(() => pane.locator("[data-diff-clip] .diff-code").evaluateAll(nodes =>
      nodes.filter(node => node.textContent?.includes("needle")).filter(node => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const end = range.getBoundingClientRect().right;
        const box = node.closest("[data-diff-clip]")!.getBoundingClientRect();
        return end > box.left && end <= box.right + 1;
      }).length)).toBe(2);
  });
}
