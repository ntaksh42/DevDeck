import { expect, test, type Locator } from "@playwright/test";
import { openBigDiff, showFile, topLine, watchScroll } from "./diffScroll";

test.describe.configure({ timeout: 90_000 });

const topOf = (pane: Locator) => pane.evaluate((el) => Math.round(el.scrollTop));

test("scrolling up from the end takes a focused row away without pulling the view up", async ({ page }) => {
  const { pane } = await openBigDiff(page, { files: [3000], prefs: { split: true } });
  await pane.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await expect(pane.locator('[data-window-row="2999"], [data-window-row]').last()).toBeInViewport();
  await page.waitForTimeout(400);
  const end = await topOf(pane);
  // Stands for a button in a comment or a folded gap.
  await pane.evaluate((el) => {
    const row = [...el.querySelectorAll<HTMLElement>("[data-window-row]")].pop()!;
    row.tabIndex = -1;
    row.focus({ preventScroll: true });
  });
  await pane.hover();
  for (const by of [-2400, -1200, -2400]) {
    const from = await topOf(pane);
    await page.mouse.wheel(0, by);
    await expect.poll(() => topOf(pane)).toBe(from + by);
    await page.waitForTimeout(300);
    expect(await topOf(pane)).toBe(from + by);
  }
  expect(await pane.evaluate((el) => el.contains(document.activeElement) && document.activeElement !== el)).toBe(false);
  await page.mouse.wheel(0, 6000);
  await expect.poll(() => topOf(pane)).toBe(end);
});

test("something above the view that grows leaves the lines being read in place", async ({ page }) => {
  const { pane } = await openBigDiff(page, { files: [3000], prefs: { split: true } });
  await pane.evaluate((el) => { el.scrollTop = 8000; });
  await page.waitForTimeout(500);
  const before = await topLine(pane);
  // Stands for an image in a comment that arrives late.
  await pane.evaluate((el) => {
    const above = [...el.querySelectorAll<HTMLElement>("[data-window-row]")].filter((row) => row.getBoundingClientRect().bottom < el.getBoundingClientRect().top - 100).pop()!;
    above.style.paddingBottom = "120px";
  });
  await page.waitForTimeout(300);
  const after = await topLine(pane);
  expect(after.line).toBe(before.line);
  expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1);
});

for (const allFiles of [false, true]) {
  test(`a comment at the top edge that gets longer stays where it is (all files: ${allFiles})`, async ({ page }) => {
    const { pane } = await openBigDiff(page, { files: [3000], prefs: { split: true, allFiles } });
    await pane.evaluate((el) => { el.scrollTop = 8000; });
    await page.waitForTimeout(500);
    const moved = await pane.evaluate(async (el) => {
      const edge = el.getBoundingClientRect().top;
      const row = [...el.querySelectorAll<HTMLElement>("[data-window-row]")].find((r) => r.getBoundingClientRect().bottom > edge)!;
      const comment = document.createElement("div");
      comment.style.height = "200px";
      row.append(comment);
      const wait = () => new Promise((resolve) => setTimeout(resolve, 400));
      await wait();
      el.scrollTop += comment.getBoundingClientRect().top - edge + 60;
      await wait();
      const top = comment.getBoundingClientRect().top;
      comment.style.height = "260px";
      await wait();
      return comment.getBoundingClientRect().top - top;
    });
    expect(Math.abs(moved)).toBeLessThanOrEqual(1);
  });
}

test("a long way up without a pause does not end at the first line too early", async ({ page }) => {
  const { pane } = await openBigDiff(page, { files: [20_000], longEvery: 3, viewport: { width: 1600, height: 2160 }, prefs: { split: true, wrapLines: true } });
  await pane.evaluate((el) => { el.scrollTop = 60_000; });
  await page.waitForTimeout(500);
  // As in one long gesture: nothing says that the scrolling is over.
  await page.evaluate(() => window.addEventListener("scrollend", (event) => event.stopImmediatePropagation(), true));
  const seen = await watchScroll(pane, { by: -1400, times: 30 });
  expect(seen.moved).toEqual([]);
  expect(seen.blank).toEqual([]);
  expect(seen.compared).toBeGreaterThan(100);
  const row = await topLine(pane);
  expect(Number(row.line.split(":").pop())).toBeGreaterThan(200);
});

test("a comment above the lines of a file that grows leaves the lines in place", async ({ page }) => {
  const { pane } = await openBigDiff(page, { files: [3000], prefs: { split: true } });
  // Stands for a comment on the whole file, with an image that arrives late.
  await pane.evaluate((el) => {
    const note = document.createElement("div");
    note.dataset.note = "";
    note.style.height = "100px";
    note.append(document.createElement("p"));
    el.firstElementChild!.after(note);
    el.scrollTop = 8000;
  });
  await page.waitForTimeout(500);
  const before = await topLine(pane);
  await pane.evaluate((el) => { el.querySelector<HTMLElement>("[data-note]")!.style.height = "260px"; });
  await page.waitForTimeout(300);
  expect(await topLine(pane)).toEqual(before);
});

test("going back to a file shows it where it was left, whatever stands above the lines of the other", async ({ page }) => {
  const { review, pane } = await openBigDiff(page, { files: [150, 150], longEvery: 2, commentOn: 1, prefs: { split: true, wrapLines: true } });
  const left: Awaited<ReturnType<typeof topLine>>[] = [];
  for (const [file, top] of [[0, 900], [1, 1400]]) {
    await showFile(pane, review, file);
    if (file === 1) await expect(pane).toContainText("Comments on the file");
    await pane.evaluate((el, top) => { el.scrollTop = top; }, top);
    await page.waitForTimeout(400);
    left.push(await topLine(pane));
  }
  for (const file of [0, 1, 0]) {
    await showFile(pane, review, file);
    await page.waitForTimeout(400);
    expect(await topLine(pane)).toEqual(left[file]);
  }
});
