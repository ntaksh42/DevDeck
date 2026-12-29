import { expect, test, type Page } from "@playwright/test";
import { openBigDiff } from "./diffScroll";

const selected = (page: Page) => page.locator("[data-diff-scroll] .diff-range-selected").allTextContents().then((parts) => parts.join(""));
const caretBox = async (page: Page) => (await page.locator('[data-diff-caret="true"]').boundingBox())!;

for (const split of [false, true]) {
  test(`moves and selects by word and over line ends (split: ${split})`, async ({ page }) => {
    await openBigDiff(page, { files: [60], prefs: { split } });
    const cursor = page.locator("[data-diff-cursor]").last();
    await page.keyboard.press("Home");
    await page.keyboard.press("Control+Shift+ArrowRight");
    const word = await selected(page);
    expect(word).toMatch(/^\w+$/);
    await page.keyboard.press("Control+Shift+ArrowRight");
    expect((await selected(page)).length).toBeGreaterThan(word.length);
    expect(await selected(page)).toContain(word);
    await page.keyboard.press("Control+Shift+ArrowLeft");
    await page.keyboard.press("Control+Shift+ArrowLeft");
    expect(await selected(page)).toBe("");
    // The end of the line leads to the next one on the same half.
    const caretSide = () => page.locator('[data-diff-caret="true"]').evaluate((el) => el.closest<HTMLElement>("[data-diff-side]")?.dataset.diffSide ?? null);
    const side = await caretSide();
    const line = await cursor.textContent();
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowRight");
    await expect(cursor).not.toHaveText(line!);
    expect(await caretSide()).toBe(side);
    await page.keyboard.press("ArrowLeft");
    await expect(cursor).toHaveText(line!);
  });
}

test("Shift+click selects from where the keyboard left the caret", async ({ page }) => {
  await openBigDiff(page, { files: [60], prefs: { split: false } });
  await page.keyboard.press("Home");
  await page.keyboard.press("Control+ArrowRight");
  const from = await caretBox(page);
  await page.keyboard.press("End");
  const to = await caretBox(page);
  await page.keyboard.press("Home");
  await page.keyboard.press("Control+ArrowRight");
  const cell = page.locator("[data-diff-cursor] [data-diff-code-line]");
  const text = (await cell.textContent())!;
  await page.keyboard.down("Shift");
  await page.mouse.click(to.x - 1, to.y + to.height / 2);
  await page.keyboard.up("Shift");
  const got = await page.evaluate(() => window.getSelection()!.toString());
  expect(from.x).toBeLessThan(to.x);
  expect(got).toBe(text.slice(/^\s*\w+/.exec(text)![0].length));
  // The keyboard goes on from there.
  await page.keyboard.press("Shift+ArrowLeft");
  expect(await selected(page)).toBe(got.slice(0, -1));
});

test("a long line scrolls sideways with the caret and Shift+Page Down selects a page", async ({ page }) => {
  const { pane } = await openBigDiff(page, { files: [900], longEvery: 1, prefs: { split: false, fullFile: true, wrapLines: false } });
  await page.keyboard.press("End");
  const left = () => pane.evaluate((el) => Math.max(el.scrollLeft, ...[...el.querySelectorAll(".overflow-x-auto")].map((x) => x.scrollLeft)));
  const end = await left();
  expect(end).toBeGreaterThan(100);
  await page.keyboard.press("Control+ArrowLeft");
  await expect(page.locator('[data-diff-caret="true"]')).toBeInViewport();
  expect(await left()).toBeGreaterThan(100);
  await page.keyboard.press("Home");
  const at = () => page.locator("[data-diff-cursor]").getAttribute("data-diff-line").then(Number);
  const before = await at();
  await page.keyboard.press("Shift+PageDown");
  await expect.poll(at).toBeGreaterThan(before + 10);
  expect((await selected(page)).length).toBeGreaterThan(500);
  await page.keyboard.press("Shift+PageUp");
  await page.keyboard.press("Control+Shift+Home");
  await expect.poll(at).toBe(0);
});
