import { expect, test } from "@playwright/test";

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
    expect(await pane.locator("[data-diff-line]").count()).toBeLessThan(250);
    await page.keyboard.press("ArrowDown");
    await expect(pane.locator('[data-diff-line="1"]')).toBeInViewport();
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
  const drift = await pane.evaluate(async (el) => {
    const paint = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const top = el.getBoundingClientRect().top;
    let worst = 0;
    for (let i = 0; i < 60; i++) {
      const row = [...el.querySelectorAll("[data-diff-line]")].find((r) => r.getBoundingClientRect().top > top + 300);
      if (!row) throw Error("blank viewport");
      const before = row.getBoundingClientRect().top;
      el.scrollTop -= 250;
      await paint();
      if (!row.isConnected) throw Error("visible row unmounted");
      worst = Math.max(worst, Math.abs(row.getBoundingClientRect().top - before - 250));
    }
    return worst;
  });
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
      await page.keyboard.press("s");
      line = pane.locator('[data-diff-cursor="true"]').last();
    }
    await expect(line).toBeInViewport();
    const text = (await line.innerText()).match(/(line|edited) \d+/)![0];
    if (!cursorShown) expect(Number(text.split(" ")[1])).toBeGreaterThan(520);
    for (const key of ["f", ...(cursorShown ? ["e", "Shift+E"] : []), "f", "s", "s", "w", "w", "w"]) {
      await page.keyboard.press(key);
      await expect(line, key).toContainText(text);
      await expect(line, key).toBeInViewport();
    }
    if (cursorShown) return;
    // Folding the lines around the cursor leaves it on the line next to them.
    await page.keyboard.press("f");
    await expect(line).toContainText(text);
    await page.keyboard.press("Shift+E");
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
  await page.keyboard.press("Control+f");
  await page.keyboard.type("needle");
  await expect(pane.locator("mark[aria-current]").first()).toBeInViewport();
  await expect.poll(async () => (await shifts())[0]).toBeLessThan(0);
});
