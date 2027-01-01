import { expect, test } from "@playwright/test";

test("pane highlight follows comment input and Agent focus but skips grid panes", async ({ page }) => {
  await page.setViewportSize({ width: 1800, height: 900 });
  await page.goto("/");
  const grid = page.getByRole("grid", { name: "My review pull requests" });
  await expect(grid).toBeVisible();
  await expect(page.locator("[data-pr-comments-toggle]")).toBeVisible();
  const highlighted = () => page.locator("[data-focus-pane]").evaluateAll((panes) =>
    panes.filter((pane) => getComputedStyle(pane, "::after").boxShadow !== "none")
      .map((pane) => pane.getAttribute("data-focus-pane")),
  );
  await page.keyboard.press("Control+j");
  await expect(page.getByRole("complementary", { name: "Agent", exact: true })).toBeVisible();
  // Opening the panel moves the focus to its input, a moment after it shows.
  await expect(page.locator("[data-agent-composer] textarea")).toBeFocused();
  await grid.focus();
  await expect(grid).toBeFocused();
  await expect.poll(highlighted).toEqual([]);
  await page.keyboard.press("m");
  const comment = page.getByRole("textbox", { name: "Add a comment…", exact: true });
  await expect(comment).toBeFocused();
  await expect.poll(highlighted).toEqual(["review"]);
  await page.getByLabel("Agent conversations", { exact: true }).focus();
  await expect.poll(highlighted).toEqual(["agent"]);
  await page.keyboard.press("Control+g");
  await expect.poll(() => grid.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await expect.poll(highlighted).toEqual([]);
  await page.locator("body").click({ position: { x: 1, y: 1 } });
  await expect.poll(highlighted).toEqual([]);

  // Single-pane Settings skips the outer focus frame until Agent splits the window.
  await page.keyboard.press("Control+j");
  await expect(page.getByRole("complementary", { name: "Agent", exact: true })).toHaveCount(0);
  await page.keyboard.press("Control+,");
  const filterSettings = page.getByRole("searchbox", { name: "Filter settings" });
  await filterSettings.focus();
  const viewFrameShadow = () =>
    page.locator("[data-focus-frame]:has(> [data-focus-pane='view'])")
      .evaluate((el) => getComputedStyle(el, "::after").boxShadow);
  await expect.poll(viewFrameShadow).toBe("none");
  await page.keyboard.press("Control+j");
  await expect(page.getByRole("complementary", { name: "Agent", exact: true })).toBeVisible();
  await filterSettings.focus();
  await expect.poll(viewFrameShadow).not.toBe("none");
});

test("the board's frame does not scroll away with its columns", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("azdodeck:workItemViewLayout:frame-test", "board");
    localStorage.setItem("azdodeck:workItemQueryViews", JSON.stringify([
      { id: "frame-test", name: "Frame test", projectId: "platform", pinned: true, wiql: "SELECT [System.Id] FROM WorkItems", extraColumns: [] },
    ]));
  });
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/");
  await expect(page.getByRole("grid", { name: "My review pull requests" })).toBeVisible();
  await page.keyboard.press("g");
  await page.keyboard.press("v");
  const board = page.locator("[data-focus-pane='board']");
  await expect(board.getByRole("option").first()).toBeVisible();
  await board.getByRole("option").first().focus();
  // Room to scroll is what carried the frame away.
  expect(await board.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  const shadow = (selector: string) => page.locator(selector).evaluate((el) => getComputedStyle(el, "::after").boxShadow);
  await expect.poll(() => shadow("[data-focus-frame]:has(> [data-focus-pane='board'])")).not.toBe("none");
  expect(await shadow("[data-focus-pane='board']")).toBe("none");
});
