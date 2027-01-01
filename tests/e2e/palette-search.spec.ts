import { expect, test, type Page } from "@playwright/test";

test("palette opens exact work item and active PR IDs with the keyboard", async ({ page }) => {
  await page.goto("/");
  const initialGrid = page.getByRole("grid", { name: "My review pull requests" });
  await initialGrid.waitFor();
  await initialGrid.focus();
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  const input = palette.getByRole("combobox");
  await expect(input).toBeFocused();
  await expect(palette.getByRole("status")).toContainText("Demo data only");
  await input.fill("#123");
  await expect(palette.getByRole("option", { name: /#123 Validate onboarding/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  const workItem = page.getByRole("dialog", { name: "Work item #123" });
  await expect(workItem.locator("[data-primary-preview='true']")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(workItem).toBeHidden();
  await expect(initialGrid).toBeFocused();

  await page.keyboard.press("Control+k");
  await expect(palette.getByText("Recent", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();

  await page.keyboard.press("Control+k");
  await input.fill("pr: 42");
  await expect(palette.getByRole("option", { name: /^!42 Add pull request search dashboard/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  const diff = page.getByRole("dialog", { name: "Review files of pull request 42" });
  await expect(diff).toBeVisible();
  await diff.getByRole("button", { name: "Back", exact: true }).press("Enter");
  await expect(diff).toBeHidden();
  await expect(initialGrid).toBeVisible();
});

test("palette does not use numeric prefixes and contains Tab navigation", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  const input = palette.getByRole("combobox");
  await input.fill("wi: 12");
  await expect(palette.getByText(/No matching items or commands/)).toBeVisible();
  await expect(palette.getByRole("option", { name: /#123/ })).toHaveCount(0);
  await page.keyboard.press("Shift+Tab");
  await expect(palette.getByRole("button", { name: "Search tips" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(input).toBeFocused();
});

async function openPalette(page: Page) {
  await page.goto("/");
  const grid = page.getByRole("grid", { name: "My review pull requests" });
  await grid.waitFor();
  await grid.focus();
  await page.keyboard.press("Control+k");
  return page.getByRole("dialog", { name: "Command palette" });
}

test("words from several fields find an item, and the last row searches everywhere", async ({ page }) => {
  const palette = await openPalette(page);
  await page.keyboard.type("carol biometric");
  await expect(palette.getByRole("option", { name: /#175 Add biometric auth/ })).toBeVisible();
  await expect(palette.getByRole("option", { name: /!180 Add biometric auth/ })).toBeVisible();

  await palette.getByRole("combobox").fill("auth");
  const everywhere = palette.getByRole("option", { name: /Search everywhere for “auth”/ });
  await expect(everywhere).toBeVisible();
  for (let step = 0; step < 20 && (await everywhere.getAttribute("aria-selected")) !== "true"; step += 1) {
    await page.keyboard.press("ArrowDown");
  }
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  const search = page.getByRole("searchbox", { name: /Search across Pull Requests/i });
  await expect(search).toHaveValue("auth");
  await expect(search).toBeFocused();
  await expect(page.getByRole("listbox", { name: "Search result rows" }).getByRole("option").first()).toBeVisible();
});

test("a closed pull request opens by its number", async ({ page }) => {
  const palette = await openPalette(page);
  await page.keyboard.type("99");
  await expect(palette.getByRole("option", { name: /!99 Add OpenTelemetry tracing support .*Completed/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Review files of pull request 99" })).toBeVisible();

  // Another view would open behind the diff, so the palette does not offer one here.
  await page.keyboard.press("Control+k");
  await palette.getByRole("combobox").fill("auth");
  await expect(palette.getByRole("option", { name: /#175 Add biometric auth/ })).toBeVisible();
  await expect(palette.getByRole("option", { name: /Search everywhere/ })).toHaveCount(0);
});

test("the palette resumes a locally staged review at confirmation", async ({ page }) => {
  await page.addInitScript(() => {
    const notes = {
      pending: [{ id: "draft", kind: "pending", filePath: "/README.md", anchor: null, comment: { content: "Check this edge case." } }],
      later: [],
    };
    localStorage.setItem("prDiffNotes:contoso:azdo-dashboard:42", JSON.stringify(notes));
    localStorage.setItem("prDiffNotes:other:azdo-dashboard:42", JSON.stringify({ ...notes, title: "Other connection" }));
  });
  const palette = await openPalette(page);
  await expect(palette.getByRole("option", { name: /!42.*1 unsent/ })).toHaveCount(1);
  await palette.getByRole("combobox").fill("unsent: !42");
  await expect(palette.getByRole("option")).toHaveCount(1);
  await expect(palette.getByRole("option", { name: /!42.*1 unsent/ })).toBeVisible();
  await page.keyboard.press("Enter");
  const confirmation = page.getByRole("dialog", { name: "Submit review", exact: true });
  await expect(confirmation.getByText("Check this edge case.")).toBeVisible();
  await expect(confirmation.getByRole("radio", { name: /Keep as is/i })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirmation).toBeHidden();
  const diff = page.getByRole("dialog", { name: "Review files of pull request 42" });
  await expect(diff).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("grid", { name: "My review pull requests" })).toBeFocused();
  await page.keyboard.press("Control+k");
  await expect(palette.getByRole("option", { name: /!42.*1 unsent/ })).toBeVisible();
});

test("a relative Wiki preview link opens the matching Wiki page in the browser", async ({ page, context }) => {
  const wikiPath = "/contoso/Demo%20Project/_wiki/wikis/Demo-Project.wiki";
  await context.route("https://dev.azure.com/**", (route) => route.fulfill({
    contentType: "text/html",
    body: "<h1>Runbook</h1>",
  }));
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).focus();
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox").fill("wiki: deploy");
  await palette.getByRole("option", { name: /Deploy Guide/ }).click();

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

test("palette search tips and close toggle stay reachable in a short window", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 540 });
  const palette = await openPalette(page);
  const tipsButton = palette.getByRole("button", { name: "Search tips" });
  await tipsButton.click();

  const lastTip = palette.getByText("Paste it to open the item");
  await lastTip.scrollIntoViewIfNeeded();
  const buttonBox = await tipsButton.boundingBox();
  const tipBox = await lastTip.boundingBox();
  expect(buttonBox).not.toBeNull();
  expect(tipBox).not.toBeNull();
  expect(buttonBox!.y + buttonBox!.height).toBeLessThanOrEqual(540);
  expect(tipBox!.y + tipBox!.height).toBeLessThanOrEqual(540);
});
