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
    await page.keyboard.press("End");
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
    await page.keyboard.press("Home");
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
