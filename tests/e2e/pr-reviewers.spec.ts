import { expect, test } from "@playwright/test";

test("adds a reviewer with + from the list, then manages reviewers from the votes in the files", async ({ page }) => {
  await page.goto("/");
  const row = page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true });
  await row.focus();
  await page.keyboard.press("+");
  const box = page.getByLabel("Search people to add as a reviewer");
  await expect(box).toBeFocused();
  await page.keyboard.type("ali");
  const option = page.getByRole("listbox", { name: "People" }).getByRole("option").first();
  await expect(option).toBeVisible();
  const name = await option.locator("span").first().innerText();
  await page.keyboard.press("Enter");
  await expect(row).toBeFocused();
  await expect(page.locator("[data-review-preview]").getByLabel(`Remove reviewer ${name}`)).toBeAttached();

  // The box also opens while the Result tab is in front.
  await page.getByRole("tab", { name: /^Result/ }).click();
  await row.focus();
  await page.keyboard.press("+");
  await expect(box).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();

  await page.keyboard.press("v");
  const review = page.getByRole("dialog", { name: /Review files of pull request/ });
  await expect(review.locator("[data-diff-line]").first()).toBeVisible();
  await page.keyboard.press("y");
  const votes = page.getByRole("dialog", { name: "Reviewer votes" });
  await expect(votes).toBeFocused();
  const person = votes.getByRole("listitem").filter({ hasText: name });
  for (let i = 0; i < 5 && (await person.getAttribute("aria-current")) !== "true"; i += 1) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("q");
  await expect(person.getByRole("button", { name: /^Make optional/ })).toBeVisible();
  await expect(person).toHaveAttribute("aria-current", "true");
  await expect(votes).toBeFocused();
  await page.keyboard.press("Delete");
  const confirm = page.getByRole("alertdialog", { name: "Remove reviewer" });
  await confirm.getByRole("button", { name: "Remove" }).focus();
  await page.keyboard.press("Enter");
  await expect(person).toHaveCount(0);
  await expect(votes).toBeFocused();
  await page.keyboard.press("y");
  await expect(votes).toHaveCount(0);
  await expect(review).toBeFocused();
});
