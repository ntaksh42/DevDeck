import { expect, test } from "@playwright/test";

test("PR search reaches later matches and files without rendering every result", async ({ page }) => {
  await page.route("**/demo/prReview.ts*", async route => {
    const response = await route.fetch();
    const body = (await response.text())
      .replace(/function demoPrFilesFor\(pullRequestId\)\s*\{/, `$&
        return Array.from({length:151}, (_,i)=>({path:"/file"+String(i).padStart(3,"0")+".ts",changeType:"add",originalPath:null}));`)
      .replace(/function demoPrFileDiff\(input\)\s*\{/, `$&
        const sample = input.filePath.endsWith("000.ts")
          ? Array.from({length:1200}, (_,i)=>"needle "+i).join("\\n")
          : input.filePath.endsWith("150.ts") ? "lastUnique" : "other";
        return {filePath:input.filePath,baseContent:"",targetContent:sample,baseUnavailableReason:null,targetUnavailableReason:null};`);
    await route.fulfill({ response, body });
  });
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  await page.keyboard.press("v");
  await expect(page.locator("[data-diff-line]").first()).toBeVisible();
  await page.keyboard.press("Control+Shift+f");
  const panel = page.getByRole("complementary", { name: "Search in PR files" });
  const input = panel.getByRole("textbox");
  await input.fill("needle");
  // All 150 files have to be read first, three at a time with the demo's response delay.
  await expect(panel).toContainText("1200 in 1 file", { timeout: 20_000 });
  await expect(panel.getByRole("option")).toHaveCount(40);
  await panel.getByRole("button", { name: "Next", exact: true }).press("Enter");
  await expect(input).toBeFocused();
  await expect(panel.locator('[data-global-hit="40"]')).toHaveAttribute("aria-selected", "true");
  await panel.getByRole("button", { name: "Previous" }).click();
  await input.press("ArrowUp");
  await input.press("Enter");
  await expect(page.locator('[data-diff-line="1199"]')).toBeInViewport();
  await input.press("Enter");
  await expect(page.locator('[data-diff-line="0"]')).toBeInViewport();
  const toggle = panel.getByTitle("Match case");
  await toggle.press("Enter");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await input.fill("lastUnique");
  await expect(panel).toContainText("No matches");
  await panel.getByRole("button", { name: "Load more files (1 remaining)" }).press("Enter");
  await expect(input).toBeFocused();
  await expect(panel.getByRole("option")).toHaveCount(1);
  await input.press("Enter");
  await expect(page.locator('[data-diff-scroll] [data-diff-line]').first()).toContainText("lastUnique");
  await input.press("Escape");
  await expect(panel).toBeHidden();
});
