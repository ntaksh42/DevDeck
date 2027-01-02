import { expect, test } from "@playwright/test";

test("automatic review is turned on in Settings without an approval step", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const automatic = page.getByLabel("Review pull requests and investigate work items automatically");
  await expect(automatic).toBeVisible();
  await expect(page.getByLabel("Choose what to run in Auto queue first")).toHaveCount(0);
  await automatic.focus();
  await page.keyboard.press("Space");
  await expect(automatic).toBeChecked();
  await automatic.locator("xpath=ancestor::form").getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Agent command saved.")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Choose what the agent handles" })).toHaveCount(0);
});

test("retired views are gone from the sidebar, the G chain and the palette", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("azdodeck:keybindings:v1", JSON.stringify({ gotoAnalyze: "Z", gotoAutoQueue: "Y" }));
    localStorage.setItem("azdodeck:layout:navOrder", JSON.stringify(["analyze", "pipelines", "workItems", "pullRequests"]));
  });
  await page.goto("/");
  const reviews = page.getByRole("heading", { name: "Pull Requests My Reviews" });
  await expect(reviews).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Primary navigation" });
  await expect(nav.getByRole("button", { name: /^Inbox/ })).toBeVisible();
  for (const name of [/^Home/, /^Agent Work/, /^Analyze/]) {
    await expect(nav.getByRole("button", { name })).toHaveCount(0);
  }
  for (const key of ["h", "a", "y", "z"]) {
    await page.keyboard.press("g");
    await page.keyboard.press(key);
    await expect(reviews).toBeVisible();
  }
  await page.keyboard.press("g");
  await page.keyboard.press("i");
  await expect(page.getByRole("heading", { name: "Inbox", exact: true })).toBeVisible();
  await page.keyboard.press("Control+k");
  const input = page.getByRole("dialog", { name: "Command palette" }).getByRole("combobox");
  for (const name of ["Go to Home", "Go to Agent Work", "Go to Analyze"]) {
    await input.fill(name);
    await expect(page.getByRole("option", { name: new RegExp(name) })).toHaveCount(0);
  }
});
