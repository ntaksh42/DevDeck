import { expect, test } from "@playwright/test";

test("a Result pane with nothing to show folds to its tab strip and r reopens it", async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 1100 });
  await page.goto("/");
  const main = page.getByRole("main");
  const grid = main.getByRole("grid", { name: "My review pull requests" });
  await grid.getByText("Add rate limiting middleware").click();
  await main.locator(".dv-tab", { hasText: "Result" }).click();
  await main.getByRole("button", { name: /^Move Result.*panel$/ }).click();
  await page.getByRole("menuitem", { name: "Split below Reviews" }).click();

  const resultHeight = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll(".dv-groupview")]
          .find((group) => group.querySelector(".dv-tab")?.textContent?.startsWith("Result"))
          ?.getBoundingClientRect().height ?? 0,
    );
  await expect.poll(resultHeight).toBeGreaterThan(200);

  // The demo has no result file for this one.
  await grid.getByText("Approved by you").click();
  const row = grid.getByRole("row").filter({ hasText: "Dark mode support" });
  await row.click();
  await expect.poll(resultHeight).toBeLessThan(40);

  await row.press("r");
  await expect.poll(resultHeight).toBeGreaterThan(200);

  // Opening holds only until another pull request is selected.
  await grid.getByRole("row").filter({ hasText: "Add OpenTelemetry" }).click();
  await row.click();
  await expect.poll(resultHeight).toBeLessThan(40);

  // Show keeps the keyboard on the list.
  await main.getByTitle("Show the Result pane (r)").press("Enter");
  await expect.poll(resultHeight).toBeGreaterThan(200);
  await expect(row).toBeFocused();

  // A reload while folded does not leave the pane stuck as a strip.
  await grid.getByRole("row").filter({ hasText: "Add OpenTelemetry" }).click();
  await expect.poll(resultHeight).toBeLessThan(40);
  await page.waitForTimeout(500);
  await page.reload();
  await grid.getByText("Add rate limiting middleware").click();
  await expect.poll(resultHeight).toBeGreaterThan(200);
});
