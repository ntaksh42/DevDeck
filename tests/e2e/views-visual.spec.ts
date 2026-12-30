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
  await page.locator("[data-pr-comments-toggle]").click();
  const review = page.locator('[data-focus-pane="review"]:visible').first();
  // The header has no branches; completing names the target before it merges.
  await review.locator('[data-primary-preview="true"]').focus();
  await page.keyboard.press("Shift+C");
  await expect(page.getByText(/Complete \(merge\) !\d+ into main using squash\?/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText(/Complete \(merge\)/)).toHaveCount(0);
  const reviewer = review.getByTitle("Approved", { exact: true }).filter({ hasText: "Riley Reviewer" });
  await expect(reviewer.getByRole("img", { name: "Approved", exact: true })).toBeVisible();
  const line = review.locator('[data-commented-line="true"]').first();
  await expect(line.locator("td:first-child span")).toHaveCount(1);
  await expect(review.getByRole("table", { name: /Code around line/ }).first()
    .locator("tr").first().locator("td:first-child span")).toHaveCount(0);
});
test("both comment destinations remain visible while typing", async ({ page }) => {
  await page.setViewportSize({ width: 1650, height: 1000 });
  await page.goto("/?scenario=rich-text");
  const review = page.locator('[data-focus-pane="review"]:visible').first();
  await review.locator("[data-pr-comments-toggle]").click();
  const general = review.getByRole("button", { name: "Add a comment…" });
  await expect(general).toHaveAccessibleDescription(/Comment on PR.*!101/);
  await review.getByRole("button", { name: "Reply", exact: true }).first().press("Enter");
  const reply = review.getByPlaceholder("Reply…");
  await reply.fill("For this line");
  await expect(reply).toHaveAccessibleDescription(/Reply to thread.*dashboard.ts:7/);
  await general.press("Enter");
  const comment = review.getByPlaceholder("Add a comment…");
  await comment.fill("For the whole PR");
  await expect(comment).toHaveAccessibleDescription(/Comment on PR.*!101/);
  await expect(review.getByText("Comment on PR", { exact: true })).toBeVisible();
  await expect(review.getByText("Reply to thread", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1800, height: 700 });
  const body = review.locator('[data-primary-preview="true"]');
  const firstThread = review.locator('[data-thread-reply-area="true"]').first();
  expect((await comment.boundingBox())!.y).toBeLessThan((await firstThread.boundingBox())!.y);
  await body.evaluate(el => { el.scrollTop = 0; });
  await expect.poll(() => body.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
  await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(review.getByText("Reply to thread", { exact: true })).toBeInViewport();
  await expect(reply).toHaveValue("For this line");
  await expect(comment).toHaveValue("For the whole PR");
});

test("M focuses the PR comment box and Shift+M the thread reply box", async ({ page }) => {
  await page.goto("/?scenario=rich-text");
  const review = page.locator('[data-focus-pane="review"]:visible').first();
  await review.locator("[data-pr-comments-toggle]").click();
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
  await review.getByRole("heading", { name: /^Comments \(/ }).click();
  await expect(review.getByRole("button", { name: "Add a comment…" })).toBeVisible();
});

test("clicking the disabled Comment button keeps an empty box open", async ({ page }) => {
  await page.goto("/?scenario=rich-text");
  const review = page.locator('[data-focus-pane="review"]:visible').first();
  await review.locator("[data-pr-comments-toggle]").click();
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
  await review.locator("[data-pr-comments-toggle]").click();
  await review.getByRole("button", { name: "Add a comment…" }).waitFor();
  const heading = review.getByRole("heading", { name: /^Comments \(/ });
  await expect(heading).toHaveText("Comments (2)");
  await page.getByRole("grid", { name: "My review pull requests" }).focus();
  await page.keyboard.press("f");
  const toolbar = review.getByRole("toolbar", { name: /Filter comments/ });
  await expect(toolbar.getByRole("button", { name: /^All/ })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(toolbar.getByRole("button", { name: /^Resolved/ })).toBeFocused();
  await toolbar.getByRole("combobox", { name: "Author" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(toolbar.getByRole("button", { name: "Involves me" })).toBeFocused();
  await toolbar.getByRole("button", { name: /^Resolved/ }).focus();
  await page.keyboard.press("Enter");
  await expect(heading).toHaveText("Comments (1/2)");
  await expect(review.locator('[data-thread-reply="true"]')).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(review.locator('[data-primary-preview="true"]')).toBeFocused();
  await toolbar.getByRole("button", { name: /^All/ }).click();
  await expect(heading).toHaveText("Comments (2)");
});

test("My Vote is a text-width label and title labels sit on the right", async ({ page }) => {
  await page.goto("/?scenario=rich-text");
  const grid = page.getByRole("grid", { name: "My review pull requests" });
  const row = grid.getByRole("row").filter({ hasText: "!101" }).first();
  const conflicts = row.getByText("Conflicts", { exact: true });
  const title = row.getByTitle(/Add rate limiting/);
  expect((await conflicts.boundingBox())!.x).toBeGreaterThan((await title.boundingBox())!.x);
  // Status groups already separate rows by vote, so My Vote appears when grouped by repository.
  await grid.focus();
  await page.keyboard.press("b");
  const vote = grid.getByRole("row").filter({ hasText: "!101" }).first().getByTitle("No Vote", { exact: true });
  await expect(vote).toHaveText("No vote");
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

test("the thread code starts short and expands from the keyboard", async ({ page }) => {
  await page.goto("/?scenario=rich-text");
  await page.locator("[data-pr-comments-toggle]").click();
  const review = page.locator('[data-focus-pane="review"]:visible').first();
  const rows = review.getByRole("table", { name: /Code around line/ }).first().getByRole("row");
  await expect(rows).toHaveCount(5);
  const toggle = review.getByRole("button", { name: /^Show \d+ more lines$/ }).first();
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(11);
  const fewer = review.getByRole("button", { name: "Show fewer lines" });
  await expect(fewer).toBeFocused();
  await page.keyboard.press("Space");
  await expect(rows).toHaveCount(5);
});

test("a narrow review list gives up Author before the title", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 860 });
  await page.goto("/?scenario=rich-text");
  const reviews = page.locator(".dv-groupview").filter({ has: page.getByRole("grid", { name: "My review pull requests" }) }).first();
  const title = reviews.getByRole("columnheader", { name: /^Sort by Title/ });
  await expect(reviews.getByRole("columnheader", { name: /^Sort by PR#/ })).toBeVisible();
  await expect(reviews.getByRole("columnheader", { name: /^Sort by Author/ })).toHaveCount(0);
  // More than the 200px floor the title had before; widths settle after fonts load.
  await expect.poll(async () => (await title.boundingBox())!.width).toBeGreaterThan(250);
  await page.setViewportSize({ width: 2200, height: 860 });
  const author = reviews.getByRole("columnheader", { name: /^Sort by Author/ });
  await expect(author).toBeVisible();

  // A filtered Author column stays; clearing the filter hides it again and
  // leaves the focus on the grid rather than on the removed button.
  await reviews.getByRole("button", { name: "Filter by Author" }).click();
  await page.getByRole("checkbox", { name: "Bob Tanaka" }).click();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1200, height: 860 });
  await expect(author).toBeVisible();
  await reviews.getByRole("button", { name: "Filter by Author" }).click();
  await page.getByRole("checkbox", { name: "Bob Tanaka" }).click();
  await expect(author).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect.poll(() => page.evaluate(() => document.activeElement !== document.body)).toBe(true);
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("grid", { name: "My review pull requests" }).locator(":focus")).toHaveCount(1);
});
