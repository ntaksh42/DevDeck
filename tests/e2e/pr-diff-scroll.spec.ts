import { expect, test } from "@playwright/test";

// The tests that look at every frame take long on a busy machine.
test.describe.configure({ timeout: 60_000 });

for (const split of [true, false]) {
  test(`keeps wrapped rows steady while scrolling a large ${split ? "split" : "unified"} diff`, async ({ page }) => {
    await page.addInitScript((split) => {
      localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 3, split, wrapLines: true }));
    }, split);
    await page.route("**/demo/prReview.ts*", async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        /function demoPrFileDiff\(input\)\s*\{/,
        `$&
        if (input?.filePath.endsWith("config.ts")) {
          const text = Array.from({length: 4200}, (_, i) => i + " " + "word ".repeat(i % 3 ? 5 : 60)).join("\\n");
          return {filePath: input.filePath, baseContent: "original", targetContent: text, baseUnavailableReason: null, targetUnavailableReason: null};
        }`,
      );
      await route.fulfill({ response, body });
    });
    await page.goto("/");
    await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
    await page.keyboard.press("v");
    const pane = page.locator("[data-diff-scroll]");
    await expect(pane.locator('[data-diff-line="60"]')).toBeAttached();
    // Added files always use one column, even with Split selected.
    await expect(pane.getByLabel("Resize old and new sides")).toHaveCount(split ? 1 : 0);
    const drift = await pane.evaluate(async (el) => {
      const paint = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const top = el.getBoundingClientRect().top;
      let worst = 0;
      for (const step of [180, -180]) {
        for (let i = 0; i < 32; i++) {
          const row = [...el.querySelectorAll("[data-diff-line]")].find(r => r.getBoundingClientRect().bottom > top + 250);
          if (!row) throw Error("blank viewport");
          const before = row.getBoundingClientRect().top;
          el.scrollTop += step;
          await paint();
          if (!row.isConnected) throw Error("visible row unmounted");
          worst = Math.max(worst, Math.abs(row.getBoundingClientRect().top - before + step));
        }
      }
      return worst;
    });
    expect(drift).toBeLessThanOrEqual(1);
    await pane.evaluate(el => el.scrollTop = el.scrollHeight);
    await expect(pane.locator('[data-diff-line="4200"]')).toBeInViewport();
    expect(await pane.locator("[data-diff-line]").count()).toBeLessThan(500);
    await page.keyboard.press("ArrowDown");
    // The cursor was left at the top of the file: it comes to the lines in view, not the view back to it.
    await expect(pane.locator("[data-diff-cursor]").last()).toBeInViewport();
    await expect(pane.locator('[data-diff-line="4200"]')).toBeInViewport();
  });
}

test("scrolling between files does not jump to a remembered cursor", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  await page.keyboard.press("v");
  const pane = page.locator("[data-diff-scroll]");
  await expect(pane.locator("[data-diff-line]").first()).toBeVisible();
  await page.keyboard.press("a");
  const first = pane.locator("[data-diff-section]").first();
  const next = pane.locator("[data-diff-section]").nth(1);
  await expect(next.locator("[data-diff-line]").first()).toBeAttached();
  await first.locator("[data-diff-line]").first().click();
  const path = await next.getAttribute("data-diff-section");
  await pane.evaluate(el => {
    const next = el.querySelectorAll("[data-diff-section]")[1];
    el.dispatchEvent(new WheelEvent("wheel", { deltaY: 120 }));
    el.scrollTop += next.getBoundingClientRect().top - el.getBoundingClientRect().top + 180;
  });
  await expect(page.locator('[data-diff-file][aria-current="true"]')).toHaveAttribute("data-diff-file", path!);
  const offset = await next.evaluate(async section => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return section.closest("[data-diff-scroll]")!.getBoundingClientRect().top - section.getBoundingClientRect().top;
  });
  expect(Math.abs(offset - 180)).toBeLessThanOrEqual(1);
});

test("draws only the files near the view on the page of all files, without moving the others", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 2, allFiles: true })));
  await page.route("**/demo/prReview.ts*", async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(/const files = \[/, `const files = [...Array.from({length: 30}, (_, i) => ({path: "/bulk/f" + String(i).padStart(2, "0") + ".ts", changeType: "edit", originalPath: null})),`)
      .replace(/function demoPrFileDiff\(input\)\s*\{/, `$&
        if (input?.filePath.startsWith("/bulk/")) {
          const base = Array.from({length: 600}, (_, i) => "const value" + i + " = " + "word ".repeat(i % 7 ? 3 : 60) + ";");
          const target = base.map((line, i) => i % 12 ? line : line + " // changed");
          return {filePath: input.filePath, baseContent: base.join("\\n"), targetContent: target.join("\\n"), baseUnavailableReason: null, targetUnavailableReason: null};
        }`);
    await route.fulfill({ response, body });
  });
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  await page.keyboard.press("v");
  const pane = page.locator("[data-diff-scroll]");
  const section = (name: string) => pane.locator(`[data-diff-section="/bulk/${name}.ts"]`);
  const offsetOf = (name: string) => section(name).evaluate((el) =>
    el.getBoundingClientRect().top - el.closest("[data-diff-scroll]")!.getBoundingClientRect().top);
  await expect(section("f00").locator("[data-diff-line]").first()).toBeAttached();

  // A jump far down lands on the file and stays there while the files around it are drawn.
  await page.locator('[data-diff-file="/bulk/f20.ts"]').click();
  await expect(section("f20").locator("[data-diff-line]").first()).toBeInViewport();
  await expect(section("f00").locator("[data-diff-line]")).toHaveCount(0);
  await expect(section("f19").locator("[data-diff-line]").first()).toBeAttached();
  await page.waitForTimeout(500);
  expect(Math.abs(await offsetOf("f20"))).toBeLessThanOrEqual(2);
  expect(await pane.locator("[data-diff-line]").count()).toBeLessThan(3000);

  // Scrolling back up through files that are drawn on the way never moves what is on screen.
  const { worst: drift, compared } = await pane.evaluate(async (el) => {
    const paint = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const top = el.getBoundingClientRect().top;
    let worst = 0;
    let compared = 0;
    for (let i = 0; i < 60; i++) {
      const row = [...el.querySelectorAll("[data-diff-line]")].find((r) => r.getBoundingClientRect().top > top + 40);
      const before = row?.getBoundingClientRect().top ?? Infinity;
      el.scrollTop -= 250;
      await paint();
      // On a busy machine the view can be ahead of the drawing. A line that is below the view by now may move then.
      if (!row || before + 250 > top + el.clientHeight) continue;
      compared += 1;
      if (!row.isConnected) throw Error("visible row unmounted");
      worst = Math.max(worst, Math.abs(row.getBoundingClientRect().top - before - 250));
    }
    return { worst, compared };
  });
  expect(compared).toBeGreaterThan(20);
  expect(drift).toBeLessThanOrEqual(1);
});

for (const cursorShown of [true, false]) {
  test(`changing the layout keeps ${cursorShown ? "the cursor's line" : "the line scrolled to"} on screen`, async ({ page }) => {
    await page.route("**/demo/prReview.ts*", async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        /function demoPrFileDiff\(input\)\s*\{/,
        `$&
        if (input) {
          const text = (edit) => Array.from({length: 1200}, (_, i) => (edit && i % 300 === 200 ? "edited " : "line ") + (i + 1) + (i % 7 ? "" : " word".repeat(80))).join("\\n");
          return {filePath: input.filePath, baseContent: text(false), targetContent: text(true), baseUnavailableReason: null, targetUnavailableReason: null};
        }`,
      );
      await route.fulfill({ response, body });
    });
    await page.goto("/");
    await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
    await page.keyboard.press("v");
    const pane = page.locator("[data-diff-scroll]");
    await page.locator('[data-diff-file]').filter({ hasText: /\.tsx?/ }).first().click();
    await page.getByRole("dialog", { name: /Review files/ }).focus();
    await expect(pane.locator("[data-diff-line]").first()).toBeVisible();
    await page.keyboard.press("n");
    await page.keyboard.press("n");
    let line = pane.locator('[data-diff-cursor="true"]').last();
    await expect(line).toBeInViewport();
    if (!cursorShown) {
      await pane.evaluate((el) => { el.scrollTop += 2500; });
      await expect(line).not.toBeInViewport();
      await page.keyboard.press("d");
      line = pane.locator('[data-diff-cursor="true"]').last();
    }
    await expect(line).toBeInViewport();
    const text = (await line.innerText()).match(/(line|edited) \d+/)![0];
    if (!cursorShown) expect(Number(text.split(" ")[1])).toBeGreaterThan(520);
    for (const key of ["f", ...(cursorShown ? ["e", "Alt+e"] : []), "f", "d", "d", "w", "w", "w"]) {
      await page.keyboard.press(key);
      await expect(line, key).toContainText(text);
      await expect(line, key).toBeInViewport();
    }
    if (cursorShown) return;
    // Folding the lines around the cursor leaves it on the line next to them.
    await page.keyboard.press("f");
    await expect(line).toContainText(text);
    await page.keyboard.press("Alt+e");
    await expect(line).not.toContainText(text);
    await expect(line).toBeInViewport();
  });
}


test("moves lines exactly as far as the wheel through rows never drawn before, and changes the layout in one step", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 3, wrapLines: true })));
  await page.route("**/demo/prReview.ts*", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /function demoPrFileDiff\(input\)\s*\{/,
      `$&
      if (input) {
        const text = (edit) => Array.from({length: 2400}, (_, i) => (edit && i % 40 === 20 ? "edited " : "line ") + i + " word".repeat(i % 7 ? 3 : 90)).join("\\n");
        return {filePath: input.filePath, baseContent: text(false), targetContent: text(true), baseUnavailableReason: null, targetUnavailableReason: null};
      }`,
    );
    await route.fulfill({ response, body });
  });
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  await page.keyboard.press("v");
  const pane = page.locator("[data-diff-scroll]");
  await page.locator("[data-diff-file]").filter({ hasText: /\.tsx?/ }).first().click();
  await page.getByRole("dialog", { name: /Review files/ }).focus();
  await expect(pane.locator("[data-diff-line]").first()).toBeVisible();
  await pane.hover();
  await pane.evaluate((el) => { el.scrollTop = el.scrollHeight / 2; });
  await page.waitForTimeout(500);

  let worst = 0;
  for (let i = 0; i < 16; i++) {
    const row = await pane.evaluateHandle((el) => {
      const from = el.getBoundingClientRect().top + 200;
      return [...el.querySelectorAll<HTMLElement>("[data-diff-line]")].find((r) => r.getBoundingClientRect().top > from)!;
    });
    const top = () => row.evaluate((el) => el.getBoundingClientRect().top);
    const before = await top();
    await page.mouse.wheel(0, -200);
    await expect.poll(top).not.toBe(before);
    await page.waitForTimeout(50);
    worst = Math.max(worst, Math.abs((await top()) - before - 200));
  }
  expect(worst).toBeLessThanOrEqual(1);

  // Where the cursor's line is painted once the whole file is laid out.
  await page.keyboard.press("n");
  await page.keyboard.press("n");
  await expect(pane.locator('[data-diff-cursor="true"]').last()).toBeInViewport();
  const places = await pane.evaluate(async (el) => {
    const seen = new Set<number>();
    const before = el.scrollHeight;
    const channel = new MessageChannel();
    channel.port1.onmessage = () => { if (Math.abs(el.scrollHeight - before) > 2000) seen.add(Math.round(el.scrollTop / 10)); };
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "f", bubbles: true }));
    for (let i = 0; i < 40; i++) {
      await new Promise(requestAnimationFrame);
      channel.port2.postMessage(0);
    }
    return [...seen];
  });
  expect(places).toHaveLength(1);
});

test("stays on the file jumped to while the files before it are drawn", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 3, allFiles: true, split: false, wrapLines: false })));
  await page.route("**/demo/prReview.ts*", async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(/const files = \[/, `const files = [...Array.from({length: 14}, (_, i) => ({path: "/bulk/f" + String(i).padStart(2, "0") + ".ts", changeType: "edit", originalPath: null})),`)
      .replace(/function demoPrFileDiff\(input\)\s*\{/, `$&
        if (input?.filePath.startsWith("/bulk/")) {
          const base = Array.from({length: 1500}, (_, i) => "const value" + i + " = " + "word ".repeat(i % 7 ? 3 : 60) + ";");
          const target = base.map((line, i) => i % 40 === 20 ? line + " // changed" : line);
          return {filePath: input.filePath, baseContent: base.join("\\n"), targetContent: target.join("\\n"), baseUnavailableReason: null, targetUnavailableReason: null};
        }`);
    await route.fulfill({ response, body });
  });
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  await page.keyboard.press("v");
  const pane = page.locator("[data-diff-scroll]");
  await expect(pane.locator("[data-diff-line]").first()).toBeAttached();
  for (const name of ["f11", "f06", "f13", "f01", "f09"]) {
    await page.locator(`[data-diff-file="/bulk/${name}.ts"]`).click();
    const section = pane.locator(`[data-diff-section="/bulk/${name}.ts"]`);
    await expect(section.locator("[data-diff-line]").first()).toBeInViewport();
    // The files before it load and grow after the jump.
    await page.waitForTimeout(700);
    const offset = await section.evaluate((el) => el.getBoundingClientRect().top - el.closest("[data-diff-scroll]")!.getBoundingClientRect().top);
    expect(Math.abs(offset), name).toBeLessThanOrEqual(2);
  }
});

// How the lines wrap depends on the width of the letters, which differs between machines.
for (const [split, spacing] of [[true, 0], [false, 0], [false, 0.6], [false, 0.9]] as const) {
  test(`keeps the line at the top in place when the window width changes (${split ? "split" : "unified"}, letter spacing ${spacing})`, async ({ page }) => {
    await page.addInitScript((split) => localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 3, split, wrapLines: true, fullFile: true })), split);
    await page.route("**/demo/prReview.ts*", async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        /function demoPrFileDiff\(input\)\s*\{/,
        `$&
        if (input) {
          const text = (edit) => Array.from({length: 1200}, (_, i) => (edit && i % 40 === 20 ? "edited " : "line ") + i + " word".repeat(i % 3 ? 3 : 90)).join("\\n");
          return {filePath: input.filePath, baseContent: text(false), targetContent: text(true), baseUnavailableReason: null, targetUnavailableReason: null};
        }`,
      );
      await route.fulfill({ response, body });
    });
    await page.setViewportSize({ width: 1400, height: 800 });
    await page.goto("/");
    await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
    await page.keyboard.press("v");
    const pane = page.locator("[data-diff-scroll]");
    await page.locator("[data-diff-file]").filter({ hasText: /\.tsx?/ }).first().click();
    await expect(pane.locator("[data-diff-line]").first()).toBeVisible();
    await page.waitForTimeout(500);
    await page.addStyleTag({ content: `.font-code { letter-spacing: ${spacing}px !important; }` });
    await pane.evaluate((el) => { el.scrollTop = 6000; });
    await page.waitForTimeout(500);
    const row = await pane.evaluateHandle((el) => {
      const edge = el.getBoundingClientRect().top;
      return [...el.querySelectorAll<HTMLElement>("[data-diff-line]")].find((r) => r.getBoundingClientRect().bottom > edge + 1)!;
    });
    const top = () => row.evaluate((el) => (el.isConnected ? el.getBoundingClientRect().top : NaN));
    const before = await top();
    // Narrower than this Split turns into Unified, which pr-diff-layout.spec.ts covers.
    for (const width of [1250, split ? 1180 : 1100, 1300, 1400]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(250);
      expect(Math.abs((await top()) - before), String(width)).toBeLessThanOrEqual(1);
    }
  });
}

test("keeps the text in place after scrolling up to wrapped lines not drawn before", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 3, split: false, wrapLines: true, fullFile: true })));
  await page.route("**/demo/prReview.ts*", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /function demoPrFileDiff\(input\)\s*\{/,
      `$&
      if (input) {
        const text = (edit) => Array.from({length: 1200}, (_, i) => (edit && i % 40 === 20 ? "edited " : "line ") + i + " word".repeat(i % 3 ? 3 : 90)).join("\\n");
        return {filePath: input.filePath, baseContent: text(false), targetContent: text(true), baseUnavailableReason: null, targetUnavailableReason: null};
      }`,
    );
    await route.fulfill({ response, body });
  });
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  await page.keyboard.press("v");
  const pane = page.locator("[data-diff-scroll]");
  await page.locator("[data-diff-file]").filter({ hasText: /\.tsx?/ }).first().click();
  await expect(pane.locator("[data-diff-line]").first()).toBeVisible();
  await pane.evaluate((el) => { el.scrollTop = 30000; });
  await page.waitForTimeout(500);
  const moved = await pane.evaluate(async (el) => {
    const moves: number[] = [];
    for (let y = 29000; y >= 20000; y -= 1000) {
      el.scrollTop = y;
      const edge = el.getBoundingClientRect().top;
      const row = [...el.querySelectorAll("[data-diff-line]")].find((r) => r.getBoundingClientRect().bottom > edge + 1);
      const before = row?.getBoundingClientRect().top;
      await new Promise((resolve) => setTimeout(resolve, 350));
      if (row?.isConnected && before != null) moves.push(Math.round(row.getBoundingClientRect().top - before));
    }
    return moves;
  });
  expect(moved.length).toBeGreaterThan(5);
  expect(moved.filter((by) => Math.abs(by) > 1)).toEqual([]);
});

for (const allFiles of [false, true]) {
  test(`scrolls ${allFiles ? "all files" : "one file"} on a layer of its own at 100% display scaling`, async ({ page }) => {
    await page.addInitScript((allFiles) => localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 3, allFiles })), allFiles);
    await page.setViewportSize({ width: 1600, height: 300 });
    await page.goto("/");
    await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
    await page.keyboard.press("v");
    const pane = page.locator("[data-diff-scroll]");
    await expect(pane.locator("[data-diff-line]").first()).toBeVisible();
    expect(await page.evaluate(() => devicePixelRatio)).toBe(1);

    const cdp = await page.context().newCDPSession(page);
    let heights: number[] = [];
    cdp.on("LayerTree.layerTreeDidChange", ({ layers }) => { if (layers) heights = layers.map((layer) => layer.height); });
    await cdp.send("DOM.enable");
    await cdp.send("LayerTree.enable");
    // Without its own layer the whole pane is painted again for every scrolled frame, which stutters on a 4K screen.
    await expect.poll(async () => {
      const { content, view } = await pane.evaluate((el) => {
        el.scrollTop = el.scrollTop ? 0 : 40;
        return { content: el.scrollHeight, view: el.clientHeight };
      });
      return content > view + 40 && heights.some((height) => Math.abs(height - content) <= 2);
    }).toBe(true);
  });
}

for (const allFiles of [false, true]) {
  test(`page keys scroll the diff and take the cursor along (all files: ${allFiles})`, async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 420 });
    await page.addInitScript((allFiles) => {
      localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 3, fullFile: true, allFiles }));
    }, allFiles);
    await page.goto("/");
    await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
    await page.keyboard.press("v");
    const pane = page.locator("[data-diff-scroll]");
    const cursor = pane.locator('[data-diff-cursor="true"]').first();
    await expect(cursor).toBeInViewport();
    const top = () => pane.evaluate((el) => el.scrollTop);
    await page.keyboard.press("PageDown");
    const paged = await top();
    expect(paged).toBeGreaterThan(0);
    await expect(cursor).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Shift+Space");
    expect(await top()).toBeLessThan(paged);
    await page.keyboard.press("Control+End");
    await expect.poll(() => pane.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(2);
    await page.keyboard.press("Control+Home");
    expect(await top()).toBe(0);
    await expect(cursor).toBeInViewport({ ratio: 1 });
  });
}

test("Ctrl+End moves the cursor to the last line when several files share the final page", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 3, fullFile: true, allFiles: true }));
  });
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  await page.keyboard.press("v");
  const pane = page.locator("[data-diff-scroll]");
  await expect(pane.locator("[data-diff-cursor]").first()).toBeInViewport();
  await page.keyboard.press("Control+End");
  const files = pane.locator("[data-diff-section]");
  await expect(files.nth(-2)).toBeInViewport();
  const last = files.last().locator("[data-diff-line]").last();
  await expect(last).toBeInViewport();
  await expect(last).toHaveAttribute("data-diff-cursor", "true");
});

test("a file keeps its height when the reader scrolls into it and out of it again", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("prDiffReviewPrefs", JSON.stringify({ version: 3, allFiles: true, renderedMarkdown: true })));
  await page.route("**/demo/prReview.ts*", async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(/const files = \[/, `const files = [...["a.ts", "comment.ts", "guide.md", "logo.svg", "space.ts", "z.ts"].map((name) => ({path: "/kinds/" + name, changeType: "edit", originalPath: null})),`)
      .replace(/function demoPrFileDiff\(input\)\s*\{/, `$&
        if (input?.filePath.startsWith("/kinds/")) {
          const code = (word) => Array.from({length: 120}, (_, i) => (i % 40 === 20 ? word : "line") + " " + i).join("\\n");
          const guide = (word) => Array.from({length: 40}, (_, i) => "## Part " + i + "\\n\\n" + (i === 7 ? word : "Some text")).join("\\n\\n");
          const logo = (color) => '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="' + color + '"/></svg>';
          const [baseContent, targetContent] = input.filePath.endsWith(".md") ? [guide("old"), guide("new")]
            : input.filePath.endsWith(".svg") ? [logo("red"), logo("blue")]
            : input.filePath.endsWith("space.ts") ? ["a = 1;\\n", "a  =  1;\\n"] : [code("old"), code("new")];
          return {filePath: input.filePath, baseContent, targetContent, baseUnavailableReason: null, targetUnavailableReason: null};
        }`)
      // A comment on the whole file stands above its lines.
      .replace(/const threads(?:: PrThread\[\])? = \[/, `$&{id: 900, status: "active", isResolved: false, filePath: "/kinds/comment.ts", rightLine: null, rightLineEnd: null, leftLine: null, leftLineEnd: null,
        comments: [{id: 1, parentCommentId: 0, content: "On the file", author: "Riley Reviewer", publishedDate: "2026-05-22T09:00:00Z", isSystem: false, isMine: false, likesCount: 0, isLikedByMe: false}]},`);
    await route.fulfill({ response, body });
  });
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  await page.keyboard.press("v");
  const pane = page.locator("[data-diff-scroll]");
  const section = (name: string) => pane.locator(`[data-diff-section="/kinds/${name}"]`);
  const file = (name: string) => page.locator(`[data-diff-file="/kinds/${name}"]`);
  const height = (name: string) => section(name).evaluate((el) => el.offsetHeight);
  const names = ["a.ts", "comment.ts", "guide.md", "logo.svg", "space.ts"];
  for (const [at, name] of names.entries()) {
    if (at === 0) continue;
    await file(name).click();
    await expect(file(name)).toHaveAttribute("aria-current", "true");
    await expect(section(name).getByText("Loading…")).toHaveCount(0);
    await expect(section(name).locator("[data-diff-line], h2, img").first()).toBeAttached();
    if (name === "comment.ts") await expect(section(name)).toContainText("Comments on the file");
    const inside = await height(name);
    // The file next to it, so that this one stays drawn.
    await file(names[at - 1]).click();
    await expect(file(names[at - 1])).toHaveAttribute("aria-current", "true");
    expect(await height(name), name).toBe(inside);
  }
});
