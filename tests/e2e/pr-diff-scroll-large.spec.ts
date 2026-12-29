import { expect, test, type Locator } from "@playwright/test";
import { bigFile, openBigDiff, showFile, topLine, watchScroll } from "./diffScroll";

// Every frame is looked at, and a machine without a graphics card paints a tall screen slowly.
test.describe.configure({ timeout: 90_000 });

const LAPTOP = { width: 1366, height: 768 };
const FOUR_K = { width: 3840, height: 2160 };
// How many lines are drawn depends on the height alone. Painting the full width without a graphics card takes most of a test's time.
const TALL = { width: 1600, height: FOUR_K.height };
const SCREENS = [
  { name: "a laptop screen", viewport: LAPTOP },
  { name: "a screen as tall as 4K", viewport: TALL },
];
const MANY_FILES = [300, 3000, 60, 900, 5000, 150, 2500, 20, 1200, 4000, 800, 2000];

async function expectSteady(pane: Locator, scroll: Parameters<typeof watchScroll>[1]) {
  const seen = await watchScroll(pane, scroll);
  expect(seen.blank, "blank frames").toEqual([]);
  expect(seen.moved, "lines that moved by themselves").toEqual([]);
  return seen;
}

for (const { name, viewport } of SCREENS) {
  for (const [layout, prefs, longEvery] of [
    ["split", { split: true, wrapLines: false }, 0],
    ["split and wrapped", { split: true, wrapLines: true }, 3],
    ["unified and wrapped", { split: false, wrapLines: true }, 3],
  ] as const) {
    test(`a file of 20,000 lines is never blank and never slips on ${name} (${layout})`, async ({ page }) => {
      const { pane } = await openBigDiff(page, { files: [20_000], viewport, prefs, longEvery });
      const wheel = await expectSteady(pane, { by: 120, times: 25 });
      expect(wheel.compared).toBeGreaterThan(100);
      await expectSteady(pane, { by: -120, times: 25 });
      await expectSteady(pane, { by: 700, times: 15 });
      await expectSteady(pane, { by: -700, times: 15 });
      // Dragging the scroll bar goes to lines not drawn yet.
      const dragged = await expectSteady(pane, { to: [0.5, 0.1, 0.93, 0.33, 0.34, 1, 0], settle: 4 });
      expect(dragged.mostLines).toBeLessThan(900);
    });
  }

  test(`all files on one page are never blank and never slip on ${name} while they load`, async ({ page }) => {
    const { pane } = await openBigDiff(page, { files: MANY_FILES, delay: 150, longEvery: 5, viewport, prefs: { split: true, wrapLines: true, allFiles: true } });
    // The files next to the first one load before the reader sets off.
    await expect(pane.locator(`[data-diff-section="${bigFile(1)}"] [data-diff-line]`).first()).toBeAttached();
    const wheel = await expectSteady(pane, { by: 120, times: 30 });
    expect(wheel.compared).toBeGreaterThan(100);
    await expectSteady(pane, { by: -120, times: 30 });
    const screenful = await pane.evaluate((el) => el.clientHeight - 64);
    await expectSteady(pane, { by: screenful, times: 6, settle: 12 });
    await expectSteady(pane, { by: -screenful, times: 6, settle: 12 });
  });

  test(`the cursor stays on screen from one end of a long file to the other on ${name}`, async ({ page }) => {
    const { pane } = await openBigDiff(page, { files: [20_000], viewport, longEvery: 7, prefs: { split: false, wrapLines: true } });
    const cursor = pane.locator('[data-diff-cursor="true"]').last();
    await page.keyboard.press("Control+End");
    await expect(cursor).toContainText("0:19999");
    await expect(cursor).toBeInViewport({ ratio: 0.98 });
    await expect.poll(() => pane.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(2);
    await page.keyboard.press("PageUp");
    await expect(cursor).toBeInViewport({ ratio: 0.98 });
    for (let i = 0; i < 60; i += 1) await page.keyboard.press("ArrowUp");
    await expect(cursor).toBeInViewport({ ratio: 0.98 });
    // Each change is 40 lines from the last.
    await page.keyboard.press("p");
    const from = Number((await cursor.innerText()).match(/0:(\d+)/)![1]);
    for (let i = 1; i <= 8; i += 1) {
      await page.keyboard.press("p");
      await expect(cursor).toContainText(`0:${from - i * 40}`);
      await expect(cursor).toBeInViewport({ ratio: 0.98 });
    }
    await page.keyboard.press("Control+Home");
    await expect(cursor).toBeInViewport({ ratio: 0.98 });
    expect(await pane.evaluate((el) => el.scrollTop)).toBe(0);
  });
}

test("a page further on a tall screen, the files are drawn already", async ({ page }) => {
  const { pane } = await openBigDiff(page, { files: Array(60).fill(120), viewport: TALL, prefs: { split: true, allFiles: true } });
  const screenful = await pane.evaluate((el) => el.clientHeight - 64);
  // Fewer files are drawn ahead further down, where the first ones have taken up their full height.
  for (const by of [...Array(6).fill(screenful), -screenful, -screenful]) {
    // Time to read the page, in which the files around it are drawn.
    await page.waitForTimeout(1000);
    await expectSteady(pane, { by, settle: 2 });
  }
});

test("a real wheel moves a long wrapped file as far down as back up", async ({ page }) => {
  const { pane } = await openBigDiff(page, { files: [20_000], longEvery: 3, viewport: TALL, prefs: { split: false, wrapLines: true } });
  await pane.evaluate((el) => { el.scrollTop = el.scrollHeight / 2; });
  await expectSteady(pane, { settle: 5 });
  const start = await topLine(pane);
  await pane.hover();
  const turn = async (by: number) => {
    const before = await pane.evaluate((el) => el.scrollTop);
    await page.mouse.wheel(0, by);
    await expect.poll(() => pane.evaluate((el) => el.scrollTop)).not.toBe(before);
    await expectSteady(pane, { settle: 3 });
  };
  for (let i = 0; i < 6; i += 1) await turn(400);
  expect((await topLine(pane)).line).not.toBe(start.line);
  for (let i = 0; i < 6; i += 1) await turn(-400);
  const end = await topLine(pane);
  expect(end.line).toBe(start.line);
  expect(Math.abs(end.top - start.top)).toBeLessThanOrEqual(1.5);
});

test("maximizing the window in the middle of a long file fills the screen and keeps the line at the top", async ({ page }) => {
  const { pane } = await openBigDiff(page, { files: [20_000], viewport: LAPTOP, prefs: { split: true } });
  await pane.evaluate((el) => { el.scrollTop = el.scrollHeight / 2; });
  await expectSteady(pane, { settle: 5 });
  const before = await topLine(pane);
  await page.setViewportSize(FOUR_K);
  await expect.poll(() => pane.evaluate((el) => el.clientHeight)).toBeGreaterThan(1800);
  await expectSteady(pane, { settle: 10 });
  expect((await topLine(pane)).line).toBe(before.line);
  await expectSteady(pane, { by: 700, times: 10 });
});

for (const [zoom, uiScale] of [[0.5, 100], [1.5, 100], [1, 125], [0.5, 90]]) {
  test(`a long file fills a tall screen at a zoom of ${zoom} and a UI scale of ${uiScale}%`, async ({ page }) => {
    const { pane } = await openBigDiff(page, { files: [20_000], viewport: TALL, uiScale, prefs: { split: true, zoom } });
    await expect(pane).toHaveCSS("zoom", String(zoom));
    await expectSteady(pane, { by: 120, times: 12 });
    await expectSteady(pane, { by: -700, times: 10 });
    await expectSteady(pane, { to: [0.5, 0.2, 1, 0], settle: 6 });
  });
}

test("lines being read stay in place when a slow file above them arrives", async ({ page }) => {
  const { review, pane } = await openBigDiff(page, { files: [2000, 2000, 2000, 2000, 2000], delay: [0, 0, 0, 4000, 0], viewport: LAPTOP, prefs: { split: true, allFiles: true } });
  // Straight to the last file: the one before it only starts loading now.
  await showFile(pane, review, 4);
  const above = pane.locator(`[data-diff-section="${bigFile(3)}"]`);
  // Up into the file above, which is still loading, with the start of this one left on screen.
  const seen = await watchScroll(pane, { by: -200, settle: 0 });
  expect(seen.compared).toBeGreaterThan(0);
  await expect(above).toContainText("Loading…");
  const first = above.locator("[data-diff-line]").first();
  const read = pane.locator(`[data-diff-section="${bigFile(4)}"]`).getByText("new 4:20", { exact: true });
  await expect(read).toBeInViewport();
  const before = (await read.boundingBox())!.y;
  await expect(first).toBeAttached();
  await expectSteady(pane, { settle: 5 });
  expect(Math.abs((await read.boundingBox())!.y - before)).toBeLessThanOrEqual(1.5);
});

test("a slow file scrolled down into shows its start when it arrives, not its end", async ({ page }) => {
  const { pane } = await openBigDiff(page, { files: [200, 2000, 200, 200, 200, 200], delay: [0, 4000, 0, 0, 0, 0], viewport: LAPTOP, prefs: { split: true, allFiles: true } });
  const slow = pane.locator(`[data-diff-section="${bigFile(1)}"]`);
  const next = pane.locator(`[data-diff-section="${bigFile(2)}"]`);
  await slow.evaluate((section) => {
    const el = section.closest("[data-diff-scroll]")!;
    el.scrollTop += section.getBoundingClientRect().top - el.getBoundingClientRect().top + 60;
  });
  await expect(slow).toContainText("Loading…");
  await expect(next).toBeInViewport();
  await expect(slow.locator("[data-diff-line]").first()).toBeAttached();
  await expect(slow.getByText("new 1:20", { exact: true })).toBeInViewport();
});

test("a file loading under the pane's top does not displace the next visible file during wheel scrolling", async ({ page }) => {
  const { pane } = await openBigDiff(page, { files: [200, 200, 200], viewport: LAPTOP, prefs: { split: true, allFiles: true } });
  const next = pane.locator(`[data-diff-section="${bigFile(1)}"]`);
  const line = next.locator("[data-diff-line]").first();
  await expect(line).toBeAttached();
  await next.evaluate((section) => {
    const waiting = document.createElement("section");
    waiting.dataset.diffSection = "/waiting.cs";
    const placeholder = document.createElement("div");
    placeholder.dataset.diffUndrawn = "";
    placeholder.style.height = "280px";
    waiting.append(placeholder);
    section.before(waiting);
    const pane = section.closest("[data-diff-scroll]")!;
    pane.scrollTop += waiting.getBoundingClientRect().top - pane.getBoundingClientRect().top + 40;
  });
  await pane.hover();
  const beforeWheel = await pane.evaluate((el) => el.scrollTop);
  await page.mouse.wheel(0, 80);
  await expect.poll(() => pane.evaluate((el) => el.scrollTop)).toBeGreaterThan(beforeWheel);
  await expect(line).toBeInViewport();
  const before = (await line.boundingBox())!.y;
  await pane.locator('[data-diff-section="/waiting.cs"]').evaluate((section) => {
    const lines = document.createElement("div");
    lines.style.height = "1100px";
    section.replaceChildren(lines);
  });
  await expect.poll(async () => Math.abs((await line.boundingBox())!.y - before)).toBeLessThanOrEqual(1.5);
});

test("a jump to the start wins over file growth in the same frame", async ({ page }) => {
  const { pane } = await openBigDiff(page, { files: [2000, 2000], viewport: LAPTOP, prefs: { split: true, allFiles: true } });
  const second = pane.locator(`[data-diff-section="${bigFile(1)}"]`);
  await second.evaluate((section) => {
    const pane = section.closest("[data-diff-scroll]")!;
    pane.scrollTop += section.getBoundingClientRect().top - pane.getBoundingClientRect().top + 120;
  });
  const line = second.locator("[data-diff-line]").first();
  await expect(line).toBeAttached();
  await expect.poll(() => pane.evaluate((el) => el.scrollTop > el.clientHeight)).toBe(true);
  await pane.evaluate(async (el) => {
    // Let the old position settle. The mutation observer can run before scroll
    // when the next operation jumps to the start and changes the estimated height.
    el.dispatchEvent(new Event("scrollend"));
    await new Promise((resolve) => setTimeout(resolve, 280));
    el.scrollTop = 0;
    const arrived = document.createElement("div");
    arrived.style.height = "1400px";
    el.querySelector("[data-diff-section]")!.append(arrived);
  });
  await expect(pane.locator(`[data-diff-section="${bigFile(0)}"]`).getByText("new 0:20", { exact: true })).toBeInViewport();
  expect(await pane.evaluate((el) => el.scrollTop)).toBe(0);
});

test("a file left at the comments above its lines is shown there again", async ({ page }) => {
  const { review, pane } = await openBigDiff(page, { files: [2000, 2000], viewport: LAPTOP, prefs: { split: true } });
  // Stands for a long comment on the whole file.
  const comment = () => pane.evaluate((el) => {
    const note = document.createElement("div");
    note.style.height = "300px";
    el.prepend(note);
  });
  await comment();
  await pane.evaluate((el) => { el.scrollTop = 100; });
  await expectSteady(pane, { settle: 3 });
  await showFile(pane, review, 1);
  await showFile(pane, review, 0);
  await expectSteady(pane, { settle: 5 });
  expect(await pane.evaluate((el) => el.scrollTop)).toBe(100);
});

test("zooming in the middle of a long wrapped file fills the screen and stays there", async ({ page }) => {
  const { pane } = await openBigDiff(page, { files: [20_000], longEvery: 5, viewport: TALL, prefs: { split: false, wrapLines: true } });
  await expectSteady(pane, { to: [0.5], settle: 5 });
  const before = await topLine(pane);
  for (const key of ["-", "-", "-", "-", "=", "=", "=", "=", "=", "="]) {
    await page.keyboard.press(`Control+${key}`);
    const seen = await watchScroll(pane, { settle: 5 });
    expect(seen.blank, key).toEqual([]);
  }
  await page.keyboard.press("Control+0");
  await expectSteady(pane, { settle: 8 });
  // A long line cut off by the top edge can wrap into fewer rows and leave the view: a few lines, not a screenful.
  const lineNumber = (at: typeof before) => Number(at.line.split(":").pop());
  expect(Math.abs(lineNumber(await topLine(pane)) - lineNumber(before))).toBeLessThanOrEqual(5);
});

test("each long file is shown again where the reader left it", async ({ page }) => {
  const { review, pane } = await openBigDiff(page, { files: [20_000, 12_000], longEvery: 5, viewport: TALL, prefs: { split: false, wrapLines: true } });
  const left: Awaited<ReturnType<typeof topLine>>[] = [];
  for (const [file, place] of [[0, 0.6], [1, 0.3]]) {
    await showFile(pane, review, file);
    await expectSteady(pane, { to: [place], settle: 10 });
    left.push(await topLine(pane));
  }
  for (const file of [0, 1, 0]) {
    await showFile(pane, review, file);
    await expectSteady(pane, { settle: 10 });
    const now = await topLine(pane);
    expect(now.line).toBe(left[file].line);
    expect(Math.abs(now.top - left[file].top)).toBeLessThanOrEqual(1.5);
  }
});

test("reversing direction keeps the overlapping split rows mounted", async ({ page }) => {
  const { pane } = await openBigDiff(page, {
    files: [20_000], longEvery: 3, viewport: FOUR_K,
    prefs: { split: true, wrapLines: true, allFiles: false },
  });
  await expectSteady(pane, { to: [0.5], settle: 5 });
  const drift = await pane.evaluate(async (el) => {
    const view = el.getBoundingClientRect();
    const step = Math.floor(el.clientHeight * 0.72);
    let worst = 0;
    // Reverse before a deferred render can finish. Each step leaves part
    // of the previous screen visible, even when a new batch of rows arrives.
    for (let i = 0; i < 70; i++) {
      const up = i % 14 < 7;
      const y = view.top + view.height * (up ? 0.1 : 0.88);
      const row = document.elementFromPoint(view.left + 220, y)?.closest("[data-window-row]");
      if (!row) throw Error(`Blank frame at step ${i}`);
      const top = row.getBoundingClientRect().top;
      const delta = up ? -step : step;
      el.scrollTop += delta;
      await new Promise(requestAnimationFrame);
      if (!row.isConnected) throw Error(`Visible row removed at step ${i}`);
      worst = Math.max(worst, Math.abs(row.getBoundingClientRect().top - top + delta));
    }
    return worst;
  });
  expect(drift).toBeLessThanOrEqual(1);
});

test("split rows keep moving up the file during a continuous scroll through unmeasured lines", async ({ page }) => {
  const { pane } = await openBigDiff(page, {
    files: [20_000], longEvery: 3, viewport: FOUR_K,
    prefs: { split: true, wrapLines: true, allFiles: false },
  });
  await pane.evaluate((el) => { el.scrollTop = el.scrollHeight / 2; });
  const firstRow = pane.locator("[data-window-row]").first();
  await expect.poll(async () => Number(await firstRow.getAttribute("data-window-row"))).toBeGreaterThan(5000);
  const result = await pane.evaluate(async (el) => {
    const frame = () => new Promise(requestAnimationFrame);
    for (let i = 0; i < 5; i++) await frame();
    const at = () => {
      const view = el.getBoundingClientRect();
      const row = document.elementFromPoint(view.left + 150, view.top + 60)?.closest<HTMLElement>("[data-window-row]");
      if (!row) throw Error("Missing visible row");
      return row;
    };

    let previous = at();
    let top = previous.getBoundingClientRect().top;
    let travel = 0;
    let reverse = 0;
    // A continuous gesture has its own trajectory, independent of scrollTop corrections.
    el.scrollBy({ top: -4800, behavior: "smooth" });
    const until = performance.now() + 2000;
    while (performance.now() < until) {
      await frame();
      if (!previous.isConnected) throw Error("Visible row removed during scrolling");
      const moved = previous.getBoundingClientRect().top - top;
      travel += moved;
      reverse = Math.max(reverse, -moved);
      previous = at();
      top = previous.getBoundingClientRect().top;
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
    return { reverse, travel, drift: previous.getBoundingClientRect().top - top };
  });
  expect(result.reverse).toBe(0);
  expect(result.travel).toBe(4800);
  expect(result.drift).toBe(0);

  // Simulate a long gap between scroll events without ending the gesture.
  // A timer used to write scrollTop here, cancelling the remaining motion.
  const paused = await pane.evaluate(async (el) => {
    const hold = (event: Event) => event.stopImmediatePropagation();
    el.addEventListener("scrollend", hold, true);
    el.scrollTop -= 1400;
    const requested = el.scrollTop;
    await new Promise((resolve) => setTimeout(resolve, 500));
    const during = el.scrollTop;
    const view = el.getBoundingClientRect();
    const row = document.elementFromPoint(view.left + 150, view.top + 60)!;
    const top = row.getBoundingClientRect().top;
    el.removeEventListener("scrollend", hold, true);
    el.dispatchEvent(new Event("scrollend"));
    // `scrollend` also comes between two turns of the wheel: it takes a moment more until this counts as the end.
    await new Promise((resolve) => setTimeout(resolve, 400));
    return { requested, during, after: el.scrollTop, drift: row.getBoundingClientRect().top - top };
  });
  expect(paused.during).toBe(paused.requested);
  expect(paused.after).not.toBe(paused.during);
  expect(paused.drift).toBe(0);

  await watchScroll(pane, { by: -600, times: 4 });
  await pane.evaluate((el) => { el.scrollTop = 0; });
  await expect(pane.locator('[data-window-row="0"]')).toBeInViewport();
});

test("Ctrl+End on the page of all files reaches the last line although the last files are still to be loaded", async ({ page }) => {
  const files = [150, 900, 40, 1500, 150, 900, 40, 1500];
  const { pane } = await openBigDiff(page, { files, longEvery: 4, delay: 200, prefs: { split: true, wrapLines: true, allFiles: true } });
  await page.keyboard.press("Control+End");
  const last = pane.locator(`[data-diff-section="${bigFile(files.length - 1)}"]`);
  await expect(last.locator("[data-diff-cursor]").first()).toBeInViewport();
  await page.waitForTimeout(1000);
  await expect(last.locator("[data-diff-cursor]").first()).toBeInViewport();
  await expect(pane.getByText(/^line 7:1499/).first()).toBeInViewport();
  expect(await pane.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(1);
});
