import { expect, test } from "@playwright/test";

test("Insights layout aggregates by a custom field and closes the item list with Escape", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "azdodeck:workItemQueryViews",
      JSON.stringify([
        {
          id: "insights-test",
          name: "Insights test",
          projectId: "platform",
          pinned: true,
          wiql: "SELECT [System.Id] FROM WorkItems",
          extraColumns: ["System.AreaPath", "Custom.CustomerImpact"],
        },
      ]),
    );
    localStorage.setItem("azdodeck:workItemViewLayout:insights-test", "insights");
  });
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "My Reviews" })).toBeVisible();
  await page.keyboard.press("g");
  await page.keyboard.press("v");

  const insights = main.getByLabel("Work item insights");
  await expect(insights).toBeVisible();
  await expect(insights.getByRole("region", { name: "Distribution" })).toBeVisible();
  await expect(insights.getByRole("region", { name: "Heatmap" })).toBeVisible();
  await expect(insights.getByRole("region", { name: "Weekly trend" })).toBeVisible();

  // Heatmap defaults to Area Path rows × the custom field columns.
  const heatmap = insights.getByRole("region", { name: "Heatmap" });
  await expect(heatmap.getByLabel("Columns")).toHaveValue("f:Custom.CustomerImpact");
  const cell = heatmap.locator('button[data-hm]:not([aria-disabled="true"])').first();
  await cell.focus();
  await page.keyboard.press("Enter");
  const list = insights.getByRole("region", { name: "Matching items" });
  await expect(list).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(cell).toBeFocused();

  // The trend asks for the date fields, then draws a chart per area.
  const trend = insights.getByRole("region", { name: "Weekly trend" });
  await trend.getByRole("button", { name: "Add date columns" }).click();
  await expect(trend.getByRole("button", { name: /^All: [1-9]\d* opened/ })).toBeVisible();
  await expect(trend.getByRole("button", { name: /^AreaPath: Platform\\Search: \d+ opened/ })).toBeVisible();
  await page.screenshot({ path: "/tmp/insights-shot2.png" });
});
