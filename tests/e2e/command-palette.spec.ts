import { expect, test } from "@playwright/test";

test("the palette runs the screen's commands and offers no navigation", async ({ page }) => {
  await page.goto("/");
  const grid = page.getByRole("grid", { name: "My review pull requests" });
  await grid.getByRole("row", { selected: true }).focus();
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  const input = palette.getByRole("combobox");
  await expect(input).toBeFocused();
  await expect(palette.getByRole("option", { name: /Go to|^Focus/ })).toHaveCount(0);
  await input.fill("review files");
  await page.keyboard.press("Enter");

  // The diff review has commands of its own.
  const diff = page.getByRole("dialog", { name: /^Review files of pull request/ });
  await expect(diff).toBeVisible();
  await page.keyboard.press("Control+k");
  await input.fill("toggle split");
  const split = diff.getByRole("button", { name: "Split", exact: true });
  const before = await split.getAttribute("aria-pressed");
  await page.keyboard.press("Enter");
  await expect(split).not.toHaveAttribute("aria-pressed", before!);
});

test("? folds the key hint bar away and F1 still lists every key", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  const bar = page.locator("footer[aria-label='Key hints']");
  await expect(bar).toContainText("Review files");
  await page.keyboard.press("Enter");
  await expect(bar).toContainText("Back to list");
  await page.keyboard.press("?");
  await expect(bar).toHaveCount(0);
  await page.reload();
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
  await expect(bar).toHaveCount(0);
  await page.keyboard.press("?");
  await expect(bar).toBeVisible();
  await page.keyboard.press("F1");
  await expect(page.getByRole("dialog", { name: "Keyboard Shortcuts" })).toBeVisible();
});

test("a relative Wiki preview link opens the matching Wiki page in the browser", async ({ page, context }) => {
  const wikiPath = "/contoso/Demo%20Project/_wiki/wikis/Demo-Project.wiki";
  await context.route("https://dev.azure.com/**", (route) => route.fulfill({
    contentType: "text/html",
    body: "<h1>Runbook</h1>",
  }));
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
  await page.keyboard.press("Control+Shift+f");
  const search = page.getByRole("searchbox", { name: /Search across Pull Requests/i });
  await search.fill("deploy");
  await search.press("Enter");
  await page.getByRole("option", { name: /Deploy Guide/ }).press("Enter");

  const preview = page.getByRole("dialog", { name: "Wiki page /Deploy Guide" });
  const opened = context.waitForEvent("page");
  const link = preview.getByRole("link", { name: "Runbook" });
  await link.focus();
  await link.press("Enter");

  const browserTab = await opened;
  await expect(browserTab).toHaveURL((url) =>
    url.origin === "https://dev.azure.com" &&
    url.pathname === wikiPath &&
    url.searchParams.get("pagePath") === "/Runbook",
  );
});
