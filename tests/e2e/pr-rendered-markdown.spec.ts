import { expect, test } from "@playwright/test";

test("posts a thread from rendered Markdown and returns focus after keyboard cancellation", async ({ page }) => {
  await page.goto("/");
  const row = page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { name: /Migrate token signing/ });
  await row.click();
  await page.keyboard.press("v");
  const review = page.getByRole("dialog", { name: /Review files of pull request 98/ });
  await expect(review).toBeFocused();
  await expect(review.locator("[data-diff-line]").first()).toBeVisible();
  await page.keyboard.press("Control+p");
  await page.getByRole("combobox", { name: "File name" }).fill("README.md");
  await page.keyboard.press("Enter");
  await review.getByRole("checkbox", { name: /^Rendered/ }).click();
  const rendered = review.getByLabel("Rendered Markdown diff");
  const paragraph = rendered.locator('[data-markdown-side="right"] p').filter({ hasText: "Payments are retried three times." });
  await expect(paragraph).toBeVisible();
  const commentOnSelection = rendered.getByRole("button", { name: "Comment on selected Markdown" });
  // The paragraph is drawn again shortly after the view opens, which drops a
  // selection made before that.
  await expect(async () => {
    await paragraph.evaluate((node) => {
      window.getSelection()?.selectAllChildren(node);
      node.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    });
    await expect(commentOnSelection).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await commentOnSelection.click();
  const editor = rendered.getByPlaceholder("Write a comment…");
  await expect(editor).toBeFocused();
  await expect(rendered.getByText("New comment on line 3")).toBeVisible();
  await editor.fill("Clarify what counts as a retry.");
  await editor.press("Control+Enter");
  await expect(rendered.getByText("Clarify what counts as a retry.")).toBeVisible();
  await expect(rendered.getByText("After · L3")).toBeVisible();
  const before = rendered.getByRole("button", { name: "Comment on before Markdown, lines 3 to 3" });
  await before.focus();
  await page.keyboard.press("Enter");
  await expect(editor).toBeFocused();
  await expect(rendered.getByText(/New comment on line 3.*removed/)).toBeVisible();
  await editor.press("Escape");
  await expect(editor).toBeHidden();
  await expect(before).toBeFocused();
});
