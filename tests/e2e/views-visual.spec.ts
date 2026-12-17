import { expect, test } from "@playwright/test";

test("Work Item Views keeps compact rows and shows pending values until discarded", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/?scenario=rich-text");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
  await page.keyboard.press("g");
  await page.keyboard.press("v");
  const grid = page.getByRole("grid", { name: "Work items", exact: true });
  const row = grid.getByRole("row").first();
  await expect(row).toHaveCSS("height", "29px");
  await expect(row.locator("[data-sorted]")).toHaveCount(1);
  await page.getByRole("button", { name: "Sort by Title", exact: true }).press("Enter");
  await expect(row.locator("[data-sorted]")).toContainText(/Upgrade|Set up/);
  const priority = page.getByRole("button", { name: "Change priority" });
  const initial = (await priority.innerText()).trim();
  await priority.press("Enter");
  const next = initial === "1" ? "2" : "1";
  await priority.locator("..").getByRole("button", { name: next, exact: true }).press("Enter");
  const comparison = page.getByRole("group", { name: "Pending changes" });
  await expect(comparison).toContainText("Priority");
  await expect(comparison).toContainText(next);
  await page.getByRole("button", { name: "Discard pending changes" }).press("Enter");
  await expect(comparison).toHaveCount(0);
  await expect(priority).toHaveText(initial);
});

test("My Reviews distinguishes the target, reviewer votes and commented line", async ({ page }) => {
  await page.goto("/?scenario=rich-text");
  const review = page.locator('[data-focus-pane="review"]:visible').first();
  const target = review.getByText("→ main", { exact: true }).first();
  await expect(target).toBeVisible();
  await expect(target).toHaveAttribute("title", /→ main$/);
  await expect(review.getByTitle("Approved", { exact: true }).first().locator("span.absolute")).toHaveCount(1);
  const line = review.locator('[data-commented-line="true"]').first();
  await expect(line.locator("td:first-child span")).toHaveCount(1);
  await expect(review.getByRole("table", { name: /Code around line/ }).first()
    .locator("tr").first().locator("td:first-child span")).toHaveCount(0);
});
test("both comment destinations remain visible while typing", async ({ page }) => {
  await page.setViewportSize({ width: 1650, height: 1000 });
  await page.goto("/?scenario=rich-text");
  const review = page.locator('[data-focus-pane="review"]:visible').first();
  const general = review.getByRole("button", { name: "Add a comment…" });
  await expect(general).toHaveAccessibleDescription(/PR全体にコメント.*#101/);
  await review.getByRole("button", { name: "Reply", exact: true }).first().press("Enter");
  const reply = review.getByPlaceholder("Reply…");
  await reply.fill("For this line");
  await expect(reply).toHaveAccessibleDescription(/スレッドに返信.*dashboard.ts:7/);
  await general.press("Enter");
  const comment = review.getByPlaceholder("Add a comment…");
  await comment.fill("For the whole PR");
  await expect(comment).toHaveAccessibleDescription(/PR全体にコメント.*#101/);
  await expect(review.getByText("PR全体にコメント", { exact: true })).toBeVisible();
  await expect(review.getByText("スレッドに返信", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1800, height: 700 });
  const body = review.locator('[data-primary-preview="true"]');
  const firstThread = review.locator('[data-thread-reply-area="true"]').first();
  expect((await comment.boundingBox())!.y).toBeLessThan((await firstThread.boundingBox())!.y);
  await body.evaluate(el => { el.scrollTop = 0; });
  await expect.poll(() => body.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
  await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(review.getByText("スレッドに返信", { exact: true })).toBeInViewport();
  await expect(reply).toHaveValue("For this line");
  await expect(comment).toHaveValue("For the whole PR");
});

test("M focuses the PR comment box and Shift+M the thread reply box", async ({ page }) => {
  await page.goto("/?scenario=rich-text");
  const review = page.locator('[data-focus-pane="review"]:visible').first();
  await review.getByRole("button", { name: "Add a comment…" }).waitFor();
  const reply = review.locator('[data-thread-reply="true"]').first();
  await reply.waitFor();
  await page.getByRole("grid", { name: "My review pull requests" }).focus();
  await page.keyboard.press("Shift+M");
  await expect(reply).toBeFocused();
  const replies = review.locator('[data-thread-reply="true"]');
  const count = await replies.count();
  for (let i = 1; i <= count; i++) {
    await page.keyboard.press("Shift+M");
    await expect(replies.nth(i % count)).toBeFocused();
  }
  await page.keyboard.press("Enter");
  await expect(review.getByPlaceholder("Reply…")).toBeFocused();
  await page.getByRole("grid", { name: "My review pull requests" }).focus();
  await page.keyboard.press("m");
  await expect(review.getByRole("textbox", { name: "Add a comment…" })).toBeFocused();
  await review.getByRole("button", { name: /^Comments \(/ }).click();
  await expect(review.getByRole("button", { name: "Add a comment…" })).toBeVisible();
});

test("clicking the disabled Comment button keeps an empty box open", async ({ page }) => {
  await page.goto("/?scenario=rich-text");
  const review = page.locator('[data-focus-pane="review"]:visible').first();
  await review.getByRole("button", { name: "Add a comment…" }).click();
  const box = review.getByRole("textbox", { name: "Add a comment…" });
  await expect(box).toBeFocused();
  await review.getByRole("button", { name: "Comment", exact: true }).click({ force: true });
  await expect(box).toBeFocused();
  await expect(review.getByRole("button", { name: "Comment", exact: true })).toBeVisible();
});

test("F reaches the comment filter and status narrows the threads", async ({ page }) => {
  await page.goto("/?scenario=rich-text");
  const review = page.locator('[data-focus-pane="review"]:visible').first();
  await review.getByRole("button", { name: "Add a comment…" }).waitFor();
  const heading = review.getByRole("button", { name: /^Comments \(/ });
  await expect(heading).toHaveText("Comments (2)");
  await page.getByRole("grid", { name: "My review pull requests" }).focus();
  await page.keyboard.press("f");
  const toolbar = review.getByRole("toolbar", { name: /Filter comments/ });
  await expect(toolbar.getByRole("button", { name: /すべて/ })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(toolbar.getByRole("button", { name: /解決済み/ })).toBeFocused();
  await toolbar.getByRole("combobox", { name: "投稿者" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(toolbar.getByRole("button", { name: "自分が関係" })).toBeFocused();
  await toolbar.getByRole("button", { name: /解決済み/ }).focus();
  await page.keyboard.press("Enter");
  await expect(heading).toHaveText("Comments (1/2)");
  await expect(review.locator('[data-thread-reply="true"]')).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(review.locator('[data-primary-preview="true"]')).toBeFocused();
  await toolbar.getByRole("button", { name: /すべて/ }).click();
  await expect(heading).toHaveText("Comments (2)");
});

test("My Vote is a text-width label and title labels sit on the right", async ({ page }) => {
  await page.goto("/?scenario=rich-text");
  const grid = page.getByRole("grid", { name: "My review pull requests" });
  const row = grid.getByRole("row").filter({ hasText: "#101" }).first();
  const vote = row.getByTitle("No Vote", { exact: true });
  await expect(vote).toHaveText("No vote");
  const conflicts = row.getByText("Conflicts", { exact: true });
  const title = row.getByTitle(/Add rate limiting/);
  expect((await conflicts.boundingBox())!.x).toBeGreaterThan((await title.boundingBox())!.x);
});

test("filter fields and values stay editable as one query", async ({ page }) => {
  await page.goto("/?scenario=rich-text");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
  await page.keyboard.press("g");
  await page.keyboard.press("v");
  await page.getByRole("button", { name: "Filter work items" }).press("Enter");
  const input = page.getByRole("textbox", { name: "Filter", exact: true });
  await input.fill("@Eve s:Active");
  await input.press("Escape");
  const chip = page.getByRole("button", { name: "“@Eve s:Active”", exact: true });
  await expect(chip).toContainText("assignee");
  await expect(chip).toContainText("Active");
  await chip.press("Enter");
  await expect(input).toHaveValue("@Eve s:Active");
});
