import { expect, test, type Locator, type Page } from "@playwright/test";

// The WIQL editor only goes wrong when its scrollbar takes up width, as it does on Windows.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

/** Whether the middle of `locator` can be seen, not scrolled away or under something else. */
const isVisibleToReader = (locator: Locator) =>
  locator.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
  });

/** Opens the files of a pull request with 60 files of 12 lines each. */
async function openReview(page: Page) {
  await page.route("**/demo/prReview.ts*", async (route) => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(/function demoPrFilesFor\([^)]*\)\s*\{/, `$&
        return Array.from({length: 60}, (_, i) => ({path: "/src/module" + String(i).padStart(2, "0") + "/service.ts", changeType: "edit", originalPath: null}));`)
      .replace(/function demoPrFileDiff\(input\)\s*\{/, `$&
        return {filePath: input.filePath, baseContent: "a", targetContent: Array.from({length: 12}, (_, i) => "const value" + i + " = load();").join("\\n"), baseUnavailableReason: null, targetUnavailableReason: null};`);
    await route.fulfill({ response, body });
  });
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  await page.keyboard.press("v");
  await expect(page.locator("[data-diff-line]").first()).toBeVisible();
}

test("Search in PR keeps the selected hit clear of the file name above it", async ({ page }) => {
  await openReview(page);
  await page.keyboard.press("Control+Shift+f");
  const panel = page.getByRole("complementary", { name: "Search in PR files" });
  await panel.getByRole("textbox").fill("load");
  await expect(panel).toContainText("720 in 60 files", { timeout: 20_000 });
  for (let i = 0; i < 30; i += 1) await page.keyboard.press("ArrowDown");
  for (let index = 29; index >= 0; index -= 1) {
    await page.keyboard.press("ArrowUp");
    const hit = panel.locator(`[data-global-hit="${index}"]`);
    await expect(hit).toHaveAttribute("aria-selected", "true");
    expect(await isVisibleToReader(hit), `hit ${index}`).toBe(true);
  }
});

test("Go to file shows the selected file after the text changes", async ({ page }) => {
  await openReview(page);
  await page.keyboard.press("Control+p");
  const dialog = page.getByRole("dialog", { name: "Go to file" });
  const list = dialog.getByRole("listbox");
  await dialog.getByRole("option").first().hover();
  await page.mouse.wheel(0, 900);
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(300);
  await page.keyboard.type("service");
  await expect(dialog.getByRole("option", { selected: true })).toContainText("module00");
  await expect.poll(() => isVisibleToReader(dialog.getByRole("option", { selected: true }))).toBe(true);
});

test("Search starts at the top when another tab is chosen", async ({ page }) => {
  await page.goto("/?scenario=large-data");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
  await page.keyboard.press("Control+Shift+f");
  const input = page.getByRole("searchbox", { name: /Search across/ });
  await input.fill("fix");
  await input.press("Enter");
  const options = page.getByRole("listbox", { name: "Search result rows" }).getByRole("option");
  await expect.poll(() => options.count()).toBeGreaterThan(60);
  await input.press("ArrowDown");
  await page.keyboard.press("End");
  await expect(options.last()).toBeFocused();
  await page.getByRole("tab", { name: /^Pull Requests/ }).click();
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => isVisibleToReader(options.first())).toBe(true);

  // A result that the next tab lists as well stays selected, and in view.
  await options.nth(39).click();
  const picked = page.getByRole("listbox", { name: "Search result rows" }).getByRole("option", { selected: true });
  const title = await picked.textContent();
  await page.getByRole("tab", { name: /^All/ }).click();
  await expect.poll(() => options.count()).toBeGreaterThan(60);
  await expect(picked).toHaveText(title!);
  await expect.poll(() => isVisibleToReader(picked)).toBe(true);

  // Another search starts on its first result, even when it finds the picked one too.
  await input.fill("crash");
  await input.press("Enter");
  await expect.poll(() => options.count()).toBeGreaterThan(20);
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => isVisibleToReader(options.first())).toBe(true);
});

test("the colored WIQL text lies exactly under the text being edited", async ({ page }) => {
  const condition = (word: string) =>
    `AND [System.State] <> 'Closed' AND [System.Title] CONTAINS '${word}' OR [System.Id] > 100`;
  const wiql = ["SELECT [System.Id]", "FROM WorkItems", "WHERE [System.Id] > 0",
    ...["checkout", "checkbox", "shipment", "delivery"].map(condition)].join("\n");
  await page.addInitScript((wiql) => {
    localStorage.setItem("azdodeck:workItemQueryViews", JSON.stringify([
      { id: "long", name: "Long query", projectId: "platform", pinned: true, wiql },
    ]));
  }, wiql);
  await page.goto("/");
  await page.locator("nav").getByRole("button", { name: /^Long query/ }).click();
  await page.getByRole("button", { name: /More view actions/ }).click();
  await page.getByRole("menuitem", { name: /^Edit/ }).first().click();
  const layout = await page.locator("#view-wiql-input").evaluate((el) => {
    const input = el as HTMLTextAreaElement;
    const colored = input.previousElementSibling as HTMLElement;
    input.scrollTop = input.scrollHeight;
    input.dispatchEvent(new Event("scroll"));
    const of = (box: HTMLElement) => ({
      width: box.clientWidth, height: box.clientHeight, content: box.scrollHeight, top: box.scrollTop,
    });
    return { input: of(input), colored: of(colored), scrollbar: input.offsetWidth - input.clientWidth };
  });
  // Without a scrollbar that takes up width there is nothing to go wrong.
  expect(layout.scrollbar).toBeGreaterThan(5);
  expect(layout.input.top).toBeGreaterThan(0);
  // The transparent border of both boxes is the same, so equal sizes mean equal line breaks.
  expect(layout.colored).toEqual(layout.input);
});

test("Search stays where the reader scrolled when slower results arrive above", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.exposeFunction("serverMayAnswer", () => held);
  // The server's answer waits, and brings a pull request the cache does not have.
  await page.route("**/src/lib/commands/search.ts*", async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const body = source.replace(/export (async )?function searchAll\(/, "export async function searchAll(input) { await window.serverMayAnswer(); const result = await searchAllNow(input); const [pr] = result.pullRequests; return pr ? { ...result, pullRequests: [{ ...pr, pullRequestId: 99999 }, ...result.pullRequests] } : result; }\nasync function searchAllNow(");
    expect(body).not.toBe(source);
    await route.fulfill({ response, body });
  });
  await page.goto("/?scenario=large-data");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
  await page.keyboard.press("Control+Shift+f");
  const input = page.getByRole("searchbox", { name: /Search across/ });
  await input.fill("fix");
  await input.press("Enter");
  const list = page.getByLabel("Search results", { exact: true });
  const options = page.getByRole("listbox", { name: "Search result rows" }).getByRole("option");
  await expect.poll(() => options.count()).toBeGreaterThan(20);
  await list.evaluate((el) => { el.scrollTop = 600; });
  release();
  await expect(options.first()).toContainText("99999");
  expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(300);
});
