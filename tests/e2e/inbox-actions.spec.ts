import { expect, test } from "@playwright/test";

test("replies and resolves PR threads in Inbox using the keyboard", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
  const list = page.getByRole("listbox", { name: "Inbox items" });
  const row = list.getByRole("option").filter({ hasText: "!42 Add pull request search dashboard" });
  await row.focus();
  await expect(page.getByRole("button", { name: /^Reply to / })).toBeVisible();
  await list.focus();
  await page.keyboard.press("m");
  const reply = page.getByPlaceholder(/^Reply to /);
  await expect(reply).toBeFocused();
  await reply.fill("Confirmed the null handling in Inbox.");
  await page.keyboard.press("Control+Enter");
  await expect(row).toHaveCount(0);
  await expect(list.getByRole("option", { selected: true })).toBeFocused();

  const next = list.getByRole("option").filter({ hasText: "!189 " });
  await next.click();
  const resolve = page.getByRole("button", { name: /^Resolve \+ Done/ });
  await resolve.focus();
  await page.keyboard.press("Enter");
  await expect(next).toHaveCount(0);
  await expect(list.getByRole("option", { selected: true })).toBeFocused();
});

test("Ctrl+Enter opens the browser from Inbox preview but submits in the reply editor", async ({ page }) => {
  await page.addInitScript(() => {
    const state = window as Window & { openedUrls: string[] };
    state.openedUrls = [];
    window.open = (url) => {
      state.openedUrls.push(String(url));
      return null;
    };
  });
  await page.goto("/");
  await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
  const list = page.getByRole("listbox", { name: "Inbox items" });
  await list.getByRole("option").filter({ hasText: "!42 Add pull request search dashboard" }).focus();
  const preview = page.getByRole("region", { name: "Selected item" });
  await preview.focus();
  await page.keyboard.press("Control+Enter");
  const urls = () => page.evaluate(() => (window as Window & { openedUrls: string[] }).openedUrls);
  await expect.poll(urls).toEqual(["https://dev.azure.com/contoso/Platform/_git/azdo-dashboard/pullrequest/42"]);
  await page.getByRole("button", { name: /^Reply to / }).click();
  const reply = page.getByPlaceholder(/^Reply to /);
  await reply.fill("Reply instead of opening a browser.");
  await page.keyboard.press("Control+Enter");
  await expect(list.getByRole("option").filter({ hasText: "!42 Add pull request search dashboard" })).toHaveCount(0);
  expect(await urls()).toHaveLength(1);
});

test("finishes, undoes and snoozes Inbox items with the keyboard alone", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
  const list = page.getByRole("listbox", { name: "Inbox items" });
  const first = list.getByRole("option").filter({ hasText: "!42 Add pull request search dashboard" });
  await first.focus();
  const selected = list.getByRole("option", { selected: true });

  // E finishes the item; the next row is selected and keeps focus.
  await page.keyboard.press("e");
  await expect(first).toHaveCount(0);
  await expect(selected).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "Marked done" })).toBeVisible();

  // U puts it back and selects it again.
  await page.keyboard.press("u");
  await expect(selected).toContainText("!42 Add pull request search dashboard");
  await expect(selected).toBeFocused();

  // Z opens the snooze menu; a number picks a preset and focus returns to the list.
  await page.keyboard.press("z");
  await expect(page.getByRole("menu", { name: "Snooze until" })).toBeVisible();
  await page.keyboard.press("2");
  await expect(page.getByRole("menu", { name: "Snooze until" })).toHaveCount(0);
  await expect(first).toHaveCount(0);
  await expect(selected).toBeFocused();
  await expect(page.getByRole("button", { name: "Snoozed 1" })).toBeVisible();
});

test("shows the commented code and the PR summary without leaving Inbox", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
  const list = page.getByRole("listbox", { name: "Inbox items" });
  const row = list.getByRole("option").filter({ hasText: "!42 Add pull request search dashboard" });
  await row.focus();
  const context = page.getByRole("region", { name: "Context" });
  await expect(context.locator('[data-commented-line="true"]')).toContainText("options.refreshIntervalMs ?? 30000");
  await expect(page.getByTitle("Reviewers").or(page.getByText("1 required not voted")).first()).toBeVisible();
});

test("pastes a clipboard image and posts a PR reply with the keyboard", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
  const row = page.getByRole("option").filter({ hasText: "!42 Add pull request search dashboard" });
  await row.focus();
  await page.getByRole("button", { name: /^Reply to / }).click();
  const reply = page.getByPlaceholder(/^Reply to /);
  await reply.fill("Screenshot:");
  await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    const png = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG encoding failed")));
    });
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
  });
  await reply.press("End");
  await reply.press("Control+V");
  await expect(reply).toHaveValue(/Screenshot:\s+!\[Pasted image\]/);
  await expect(reply).toBeFocused();
  await reply.press("Control+Enter");
  await expect(row).toHaveCount(0);
});

test("changes the assignee of a work item from the row, inside the pane at both widths", async ({ page }, testInfo) => {
  for (const width of [1600, 1100]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
    const list = page.getByRole("listbox", { name: "Inbox items" });
    const row = list.getByRole("option").filter({ hasText: "#118 " });
    await row.click();
    const preview = page.getByRole("region", { name: "Selected item" });
    const name = preview.getByRole("button", { name: "Change assignee" });
    await expect(name).toBeVisible();
    await page.keyboard.press("a");
    const search = preview.getByPlaceholder("Search assignee…");
    await expect(search).toBeFocused();
    await page.keyboard.type("bob");
    const option = preview.getByRole("button", { name: /Bob/ });
    await expect(option).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`assignee-${width}.png`) });
    const [pane, popup] = await Promise.all([preview.boundingBox(), search.locator("..").boundingBox()]);
    expect(popup!.x).toBeGreaterThanOrEqual(pane!.x);
    expect(popup!.x + popup!.width).toBeLessThanOrEqual(pane!.x + pane!.width);
    await page.keyboard.press("ArrowDown");
    await expect(option).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(name).toHaveText(/^Bob/);
    await expect(row).toBeFocused();
  }
});

test("keeps the typed reply when the same Inbox Reply button is used again", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("complementary").first().getByRole("button", { name: /^Inbox/ }).click();
  const list = page.getByRole("listbox", { name: "Inbox items" });
  await list.getByRole("option", { name: /#123 Validate onboarding/ }).click();
  const replyButton = page.locator('[data-inbox-mention-reply="true"]');
  await replyButton.press("Enter");
  const reply = page.getByPlaceholder("Reply…", { exact: true });
  await expect(reply).toBeFocused();
  const text = (await reply.inputValue()) + "Keep these details in the reply.";
  await reply.fill(text);
  await replyButton.press("Enter");
  await expect(reply).toBeFocused();
  await expect(reply).toHaveValue(text);
});
