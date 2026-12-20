import { expect, test } from "@playwright/test";

for (const view of ["reviews", "work items"]) {
  for (const key of view === "reviews" ? ["m", "Control+m", "Shift+M"] : ["m", "Control+m"]) {
    test(`${view} reveals the full comment input from Result with ${key}`, async ({ page }) => {
      await page.setViewportSize({ width: 1150, height: 540 });
      await page.goto("/?scenario=rich-text");
      const reviews = page.getByRole("grid", { name: "My review pull requests" });
      await expect(reviews).toBeVisible();
      if (view === "work items") {
        await page.keyboard.press("g");
        await page.keyboard.press("w");
      }
      const grid = view === "reviews" ? reviews : page.getByRole("grid", { name: "Work items", exact: true });
      await expect(grid).toBeVisible();
      await page.getByRole("tab", { name: /^Result/ }).click();
      await grid.focus();
      await page.keyboard.press(key);
      if (key === "Shift+M") {
        await expect(page.getByRole("button", { name: "Reply", exact: true }).first()).toBeFocused();
        await page.keyboard.press("Enter");
      }
      const name = view === "work items" ? "Comment" : key === "Shift+M" ? "Reply…" : "Add a comment…";
      const input = page.getByRole("textbox", { name, exact: true });
      await expect(input).toBeFocused();
      await page.keyboard.type("draft");
      await expect(input).toHaveValue("draft");
      await expect(input).toBeInViewport({ ratio: 0.99 });
    });
  }
}

test("return to a thread draft after navigating back to the grid", async ({ page }) => {
  await page.setViewportSize({ width: 1150, height: 540 });
  await page.goto("/?scenario=rich-text");
  const grid = page.getByRole("grid", { name: "My review pull requests" });
  const reply = page.getByRole("button", { name: "Reply", exact: true }).first();
  await page.getByRole("button", { name: /comments/ }).waitFor();
  await grid.focus();
  await page.keyboard.press("Shift+M");
  await expect(reply).toBeFocused();
  await page.keyboard.press("Enter");
  const input = page.getByRole("textbox", { name: "Reply…", exact: true });
  await expect(input).toBeFocused();
  await page.keyboard.type("unfinished");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Control+g");
  await expect.poll(() => grid.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Shift+M");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("unfinished");
  await expect(input).toBeInViewport({ ratio: 0.99 });
});

test("Shift+M keeps the comment and reply visible, Escape returns to the list with the draft", async ({ page }) => {
  await page.setViewportSize({ width: 1260, height: 660 });
  await page.goto("/?scenario=rich-text");
  const grid = page.getByRole("grid", { name: "My review pull requests" });
  const reply = page.getByRole("button", { name: "Reply", exact: true }).first();
  await page.getByRole("button", { name: /comments/ }).waitFor();
  await grid.focus();
  await page.keyboard.press("Shift+M");
  await expect(reply).toBeFocused();
  await expect(page.getByText("Show 6 more lines").first()).toBeVisible();
  await expect(page.getByText("Could you add a test for the empty case?")).toBeInViewport({ ratio: 0.99 });
  await expect(reply).toBeInViewport({ ratio: 0.99 });
  const inGrid = () => grid.evaluate((el) => el.contains(document.activeElement));
  await page.keyboard.press("Escape");
  await expect.poll(inGrid).toBe(true);
  await page.keyboard.press("Shift+M");
  await page.keyboard.press("Enter");
  const input = page.getByPlaceholder("Reply…");
  await expect(input).toBeFocused();
  await page.keyboard.type("keep me");
  await page.keyboard.press("Escape");
  await expect.poll(inGrid).toBe(true);
  await page.keyboard.press("Shift+M");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("keep me");
});

test("Shift+M expands a folded discussion and wraps past an expanded resolved thread", async ({ page }) => {
  await page.goto("/?scenario=rich-text");
  const grid = page.getByRole("grid", { name: "My review pull requests" });
  await page.getByRole("button", { name: /comments/ }).waitFor();
  await grid.focus();
  await page.keyboard.press("m");
  const comment = page.getByPlaceholder("Add a comment…", { exact: true });
  await expect(comment).toBeFocused();
  await comment.fill("Second open discussion");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText("Second open discussion", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Expand thread", exact: true }).click();
  await expect(page.locator("[data-thread-reply]")).toHaveCount(3);
  const open = page.locator("[data-unresolved-thread]");
  await expect(open).toHaveCount(2);
  await open.first().getByRole("button", { name: "Collapse thread" }).click();
  await grid.focus();
  for (const index of [0, 1, 0]) {
    await page.keyboard.press("Shift+M");
    const target = open.nth(index).locator("[data-thread-reply]");
    await expect(target).toBeFocused();
    await expect(target).toBeInViewport({ ratio: 0.99 });
  }
  await page.keyboard.press("Enter");
  await expect(page.getByPlaceholder("Reply…")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect.poll(() => grid.evaluate((el) => el.contains(document.activeElement))).toBe(true);
});
