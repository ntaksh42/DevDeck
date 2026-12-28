import { expect, test, type Page } from "@playwright/test";

type Patch = (command: string, result: never) => unknown;

/** `patch` changes what the demo backend answers; with it a test decides what the next sync brings. */
async function open(page: Page, scenario: string, patch: Patch) {
  await page.setViewportSize({ width: 1500, height: 600 });
  await page.route("**/commands/runtime.ts*", async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const body = source.replace("return demoInvoke(command, args);", "return Promise.resolve(demoInvoke(command, args)).then((result) => window.__patch(command, result));");
    expect(body).not.toBe(source);
    await route.fulfill({ response, body });
  });
  await page.addInitScript(`window.__synced = 0; window.__patch = ${patch.toString()};`);
  await page.goto(`/?scenario=${scenario}`);
  await expect(page.getByRole("grid", { name: "My review pull requests" })).toBeVisible();
}

/** What a sync brings is different from now on. */
async function sync(page: Page) {
  await page.evaluate(() => { (window as unknown as { __synced: number }).__synced += 1; });
  await page.keyboard.press("Control+e");
}

/** Three newer rows on top of every list with each sync. */
const newer: Patch = (command, result) => {
  const ids: Record<string, string> = { list_action_inbox_items: "id", list_my_work_items: "id", list_my_review_pull_requests: "pullRequestId" };
  const field = ids[command];
  const rows = result as Record<string, unknown>[];
  if (!field || !Array.isArray(rows) || !rows.length) return result;
  const at = "2027-01-01T00:00:00Z";
  const added = Array.from({ length: 3 * (window as unknown as { __synced: number }).__synced }, (_, index) =>
    ({ ...rows[0], myVote: 0, isDraft: false, [field]: 900_000 + index, title: `Newer ${index}`, creationDate: at, changedDate: at, eventAt: at, occurredAt: at, createdAt: at }));
  return [...added, ...rows];
};

for (const { view, keys, row } of [
  { view: "My Reviews", keys: "", row: '[role="grid"] [role="row"][aria-selected]' },
  { view: "My Items", keys: "gw", row: '[role="grid"] [role="row"][aria-selected]' },
  { view: "Inbox", keys: "gi", row: '[id^="inbox-row"]' },
]) {
  test(`rows a sync adds do not move the ones being read (${view})`, async ({ page }) => {
    await open(page, "large-data", newer);
    for (const key of keys) await page.keyboard.press(key);
    const rows = page.locator(row);
    await rows.nth(3).click();
    const list = await rows.nth(3).evaluateHandle((element) => {
      let pane = element.parentElement!;
      while (!/auto|scroll/.test(getComputedStyle(pane).overflowY)) pane = pane.parentElement!;
      return pane;
    });
    const place = () => list.evaluate((pane, selector) => {
      const top = pane.getBoundingClientRect().top + 60;
      const first = [...pane.querySelectorAll<HTMLElement>(selector)].find((element) => element.getBoundingClientRect().top > top)!;
      return { text: first.innerText, top: Math.round(first.getBoundingClientRect().top) };
    }, row);
    await list.evaluate((pane) => { pane.scrollTop = 1000; });
    await page.waitForTimeout(300);
    const before = await place();
    const height = await list.evaluate((pane) => pane.scrollHeight);
    await sync(page);
    await expect.poll(() => list.evaluate((pane) => pane.scrollHeight)).toBeGreaterThan(height);
    expect(await place()).toEqual(before);
    // At the top the new rows are shown.
    await list.evaluate((pane) => { pane.scrollTop = 0; });
    await page.waitForTimeout(300);
    await sync(page);
    await expect(rows.filter({ hasText: "Newer 5" }).first()).toBeAttached();
    expect(await list.evaluate((pane) => pane.scrollTop)).toBe(0);
  });
}

async function openResult(page: Page) {
  await open(page, "default", (command, result) => {
    if (command !== "get_review_result_preview" || !result) return result;
    const line = (index: number) => `<p>${index === 60 ? "No blocking issues found" : `Paragraph ${index}`}</p>`;
    const added = "<p>Added</p>".repeat(5 * (window as unknown as { __synced: number }).__synced);
    return { ...(result as object), html: `<!doctype html><body>${added}${Array.from({ length: 120 }, (_, index) => line(index)).join("")}</body>` };
  });
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { name: /!101/ }).click();
  await page.getByRole("tab", { name: "Result" }).click();
  const frame = page.locator('[data-agent-result-frame="true"] iframe');
  const topOf = (text: string) => frame.evaluate((element: HTMLIFrameElement, text) => {
    const found = [...element.contentDocument!.querySelectorAll("p")].find((line) => line.textContent === text);
    return Math.round(found!.getBoundingClientRect().top);
  }, text);
  const scrollY = () => frame.evaluate((element: HTMLIFrameElement) => element.contentWindow!.scrollY);
  await expect.poll(() => frame.evaluate((element: HTMLIFrameElement) => element.contentDocument?.querySelectorAll("p").length)).toBe(120);
  return { frame, topOf, scrollY };
}

test("a newer result of the agent keeps the place being read", async ({ page }) => {
  const { frame, topOf } = await openResult(page);
  await frame.evaluate((element: HTMLIFrameElement) => element.contentWindow!.scrollTo(0, 900));
  const before = await topOf("Paragraph 40");
  await sync(page);
  await expect.poll(() => frame.evaluate((element: HTMLIFrameElement) => element.contentDocument?.querySelectorAll("p").length)).toBe(125);
  await expect.poll(() => topOf("Paragraph 40")).toBe(before);
});

test("a pin that comes under the pointer does not scroll the result", async ({ page }) => {
  const { frame, scrollY, topOf } = await openResult(page);
  const height = await frame.evaluate((element: HTMLIFrameElement) => element.contentWindow!.innerHeight);
  await frame.evaluate((element: HTMLIFrameElement, by) => element.contentWindow!.scrollBy(0, by), (await topOf("No blocking issues found")) - height + 40);
  const before = await scrollY();
  const pin = page.locator('[data-agent-result-frame="true"] button[title^="Note 1"]');
  await pin.hover();
  await expect(pin).toHaveClass(/bg-orange-500/);
  await page.waitForTimeout(600);
  expect(await scrollY()).toBe(before);
});

test("the pointer resting on the WIQL completions does not take the arrow keys' place", async ({ page }) => {
  await open(page, "default", (_command, result) => result);
  await page.locator("nav button").filter({ hasText: /Views/ }).first().click();
  await page.getByRole("button", { name: /Edit|Add view|New view/ }).first().click();
  await page.locator("summary", { hasText: "Query text" }).click();
  await page.locator("#view-wiql-input").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" S");
  const list = page.getByRole("listbox", { name: "WIQL completions" });
  await list.scrollIntoViewIfNeeded();
  const box = (await list.boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + 60);
  const selected = () => list.locator('[role="option"]').evaluateAll((options) => options.findIndex((option) => option.ariaSelected === "true"));
  const from = await selected();
  for (let step = 1; step <= 5; step += 1) {
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(100);
    expect(await selected()).toBe(from + step);
  }
});

test("cards a sync adds do not move the ones being read on the board", async ({ page }) => {
  await open(page, "large-data", (command, result) => {
    const rows = result as Record<string, unknown>[];
    if (command !== "run_work_item_query" || !Array.isArray(rows)) return result;
    const first = rows.find((row) => row.state === "Active")!;
    const added = Array.from({ length: 3 * (window as unknown as { __synced: number }).__synced }, (_, index) =>
      ({ ...first, id: 900_000 + index, title: `Newer ${index}` }));
    return [...added, ...rows];
  });
  await page.keyboard.press("g");
  await page.keyboard.press("v");
  await page.getByRole("button", { name: "Board", exact: true }).click();
  const column = page.locator('[data-board-column="Active"] [role="listbox"]');
  await expect(column.locator('[role="option"]').first()).toBeVisible();
  await column.evaluate((pane) => { pane.scrollTop = 1500; });
  await page.waitForTimeout(300);
  const place = () => column.evaluate((pane) => {
    const first = [...pane.querySelectorAll<HTMLElement>('[role="option"]')].find((card) => card.getBoundingClientRect().top > pane.getBoundingClientRect().top)!;
    return { text: first.innerText, top: Math.round(first.getBoundingClientRect().top) };
  });
  const before = await place();
  const height = await column.evaluate((pane) => pane.scrollHeight);
  await sync(page);
  await expect.poll(() => column.evaluate((pane) => pane.scrollHeight)).toBeGreaterThan(height);
  expect(await place()).toEqual(before);

  // Also after a visit to another view.
  await page.keyboard.press("g");
  await page.keyboard.press("i");
  await expect(column).toHaveCount(0);
  await page.keyboard.press("g");
  await page.keyboard.press("v");
  await expect(column.locator('[role="option"]').first()).toBeVisible();
  await expect.poll(place).toEqual(before);
});
