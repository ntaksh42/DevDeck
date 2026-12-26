import { expect, test } from '@playwright/test';

test('reorders watched pipelines from any sort, switching to Manual, and restores that order after reload', async ({ page }) => {
  async function openPipelines() {
    await page.getByRole('grid', { name: 'My review pull requests' }).waitFor();
    await page.keyboard.press('g');
    await page.keyboard.press('p');
  }

  await page.goto('/');
  await openPipelines();
  const sort = page.getByRole('combobox', { name: 'Sort pipelines' });
  const rows = page.locator('[data-board-header]');
  const ci = rows.filter({ hasText: 'CI' });
  const nightly = rows.filter({ hasText: 'Nightly' });
  await expect(sort).toHaveValue('status');
  // Reordering needs no mode switch: dragging in Status sort switches to Manual.
  await expect(ci).toHaveAttribute('draggable', 'true');
  await sort.selectOption('name');
  await expect(rows).toHaveText([/CI/, /Nightly/]);
  await nightly.dragTo(ci);
  await expect(sort).toHaveValue('manual');
  await expect(rows).toHaveText([/Nightly/, /CI/]);
  await expect(nightly).toHaveAttribute('aria-expanded', 'false');
  await sort.selectOption('name');
  await expect(rows).toHaveText([/CI/, /Nightly/]);
  await sort.selectOption('manual');
  await expect(rows).toHaveText([/Nightly/, /CI/]);

  await nightly.focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(nightly.getByText('Alt+↑/↓')).toBeVisible();
  await expect(rows).toHaveText([/CI/, /Nightly/]);
  await expect(nightly).toBeFocused();
  await page.keyboard.press('Alt+ArrowUp');
  await expect(rows).toHaveText([/Nightly/, /CI/]);
  await page.reload();
  await openPipelines();
  await expect(sort).toHaveValue('manual');
  await expect(rows).toHaveText([/Nightly/, /CI/]);
});

test("B sets the branch that decides a pipeline's state, with the keyboard alone", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
  await page.keyboard.press("g");
  await page.keyboard.press("p");
  const nightly = page.locator("[data-board-row]").filter({ hasText: "Nightly" });
  await expect(nightly).toContainText("Deploy2/3");

  const ci = page.locator("[data-board-row]").filter({ hasText: "CI" });
  await expect(ci).toContainText("Succeeded");
  await ci.locator("[data-board-header]").focus();
  await page.keyboard.press("b");
  const form = page.getByRole("dialog", { name: "Branch for CI" });
  await expect(form.getByLabel("Branch", { exact: true })).toBeFocused();
  await page.keyboard.type("feature/login");
  await page.keyboard.press("Tab");
  await expect(form.getByRole("button", { name: "Save" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(form).toBeHidden();
  await expect(ci).toContainText("Failed");
  await expect(ci.locator("[data-board-header]")).toBeFocused();
});
