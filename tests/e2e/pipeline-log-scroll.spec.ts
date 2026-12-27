import { expect, test, type Page } from "@playwright/test";

/**
 * Opens the log of a running job by keyboard. The log has 200 of its last
 * lines and grows by `grow` with every poll, as the tail from Azure DevOps does.
 */
async function openRunningLog(page: Page, grow = 40) {
  await page.clock.install();
  await page.route("**/demo/pipelines.ts*", async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const body = source.replace(/function demoPipelineLogTail\(logId\)\s*\{/, `$&
      window.polls = (window.polls ?? 0) + 1;
      const end = 1340 + (window.polls - 1) * ${grow};
      return { lines: Array.from({ length: 200 }, (_, i) => "output " + (end - 199 + i) + "." + ((end + i) % 3 ? "" : " word".repeat(60))), firstLine: end - 199, truncated: true };`);
    expect(body).not.toBe(source);
    await route.fulfill({ response, body });
  });
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
  await page.keyboard.press("g");
  await page.keyboard.press("p");
  const header = page.locator("[data-board-header]").filter({ hasText: "Nightly" });
  await header.focus();
  if ((await header.getAttribute("aria-expanded")) === "false") await page.keyboard.press("Enter");
  await page.getByRole("row", { name: /Running/ }).focus();
  await page.keyboard.press("Enter");
  const stage = page.getByRole("treeitem", { name: /Build/ });
  await stage.focus();
  await page.keyboard.press("ArrowRight");
  await page.getByRole("treeitem", { name: /Compile/ }).focus();
  await page.keyboard.press("Enter");
  const log = page.getByLabel("Log output");
  await expect(log).toContainText("output 1340.");
  return { log, follow: page.getByRole("button", { name: "Follow", exact: true }) };
}

test("Follow keeps the newest line of a running log on screen until the reader scrolls up", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const { log, follow } = await openRunningLog(page);
  await expect(follow).toHaveAttribute("aria-pressed", "true");
  await expect(log.getByText("output 1340.")).toBeInViewport();
  await page.clock.runFor(15_500);
  await expect(log.getByText("output 1380.")).toBeInViewport();

  await log.focus();
  await page.keyboard.press("PageUp");
  await page.clock.runFor(500);
  await expect(follow).toHaveAttribute("aria-pressed", "false");
});

test("lines being read stay in place while the log goes on, and keep their numbers", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const { log, follow } = await openRunningLog(page);
  await log.evaluate((el) => { el.scrollTop = el.scrollHeight / 2; });
  await page.clock.runFor(500);
  await expect(follow).toHaveAttribute("aria-pressed", "false");
  const topLine = () => log.evaluate((el) => {
    const edge = el.getBoundingClientRect().top;
    const row = [...el.querySelectorAll<HTMLElement>("[data-line-no]")].find((line) => line.getBoundingClientRect().top >= edge)!;
    return { text: row.innerText.replace(/\s+/g, " "), top: Math.round(row.getBoundingClientRect().top - edge) };
  });
  const before = await topLine();
  expect(before.text).toMatch(/^(\d+) output \1\./);
  await page.clock.runFor(15_500);
  await expect(log).toContainText("output 1380.");
  expect(await topLine()).toEqual(before);

  // Once the lines read are no longer in the tail, the oldest one left is shown.
  for (let poll = 0; poll < 4; poll += 1) await page.clock.runFor(15_500);
  await expect(log).toContainText("output 1540.");
  expect((await topLine()).text).toMatch(/^1341 output 1341\./);
});

test("wrapping lines keeps the line at the top in place", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const { log } = await openRunningLog(page);
  await log.evaluate((el) => { el.scrollTop = el.scrollHeight / 2; });
  await page.clock.runFor(500);
  const topNo = () => log.evaluate((el) => {
    const edge = el.getBoundingClientRect().top;
    return [...el.querySelectorAll<HTMLElement>("[data-line-no]")].find((line) => line.getBoundingClientRect().bottom > edge + 1)!.dataset.lineNo;
  });
  const before = await topNo();
  await log.focus();
  for (const wrapped of ["true", "false"]) {
    await page.keyboard.press("w");
    await expect(page.getByRole("button", { name: "Wrap", exact: true })).toHaveAttribute("aria-pressed", wrapped);
    expect(await topNo()).toBe(before);
  }
});

test("Follow turned off at the end stays off when a line is added", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const { log, follow } = await openRunningLog(page, 1);
  await follow.focus();
  await page.keyboard.press("Enter");
  await expect(follow).toHaveAttribute("aria-pressed", "false");
  await page.clock.runFor(15_500);
  await expect(log).toContainText("output 1341.");
  await page.clock.runFor(500);
  await expect(follow).toHaveAttribute("aria-pressed", "false");
});

test("a search match stays the current one while the log goes on", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const { log } = await openRunningLog(page);
  await log.focus();
  await page.keyboard.press("/");
  await page.clock.runFor(100);
  await page.keyboard.type("0.");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  const current = log.locator(".outline-orange-400");
  await expect(current).toContainText("output 1200.");
  await page.clock.runFor(15_500);
  await expect(log).toContainText("output 1380.");
  await expect(current).toContainText("output 1200.");
  await expect(current).toBeInViewport();

  // A match that leaves the tail does not take the view along to the next one.
  await log.evaluate((el) => { el.scrollTop = el.scrollHeight * 0.6; });
  await page.clock.runFor(500);
  await expect(current).not.toBeInViewport();
  await page.clock.runFor(15_500);
  await expect(log).toContainText("output 1420.");
  await expect(current).toContainText("output 1230.");
  await expect(current).not.toBeInViewport();
});
