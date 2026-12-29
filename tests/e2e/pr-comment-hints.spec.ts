import { expect, test } from "@playwright/test";

test("follows the comment being written, inserts a template and names the files not viewed", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  await page.keyboard.press("v");
  const review = page.getByRole("dialog", { name: /Review files of pull request/ });
  await expect(review.locator("[data-diff-line]").first()).toBeVisible();
  const hints = review.locator("[data-key-hint-row]");
  await expect(hints).toContainText("File");
  await page.keyboard.press("c");
  const box = review.getByPlaceholder("Write a comment…");
  await expect(box).toBeFocused();
  await expect(hints).toContainText("Post now");
  await page.keyboard.type("/na");
  await expect(page.getByRole("button", { name: /^\/naming/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue(/^Could we use a name/);
  await page.keyboard.press("Control+Shift+Enter");
  await expect(hints).toContainText("File");

  await page.keyboard.press("Alt+s");
  const submit = page.getByRole("dialog", { name: "Submit review" });
  await expect(submit).toContainText("3 of 3 files are not viewed: ");
  await page.keyboard.press("Escape");

  const height = async () => (await review.locator("footer").boundingBox())?.height;
  const before = await height();
  await review.getByRole("button", { name: /^View/ }).click();
  await page.getByRole("menuitemcheckbox", { name: "Key hints" }).click();
  await page.keyboard.press("Escape");
  await expect(hints).toBeEmpty();
  expect(await height()).toBe(before);
});
