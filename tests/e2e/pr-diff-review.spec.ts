import { expect, test } from '@playwright/test';

test('reviews PR files by keyboard: diff, viewed, line comment, back to the grid', async ({ page }) => {
  await page.goto('/');
  const grid = page.getByRole('grid', { name: 'My review pull requests' });
  const row = grid.getByRole('row', { selected: true });
  await expect(row).toBeVisible();
  await row.focus();

  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  await expect(review).toBeVisible();
  await expect(review).toBeFocused();
  const files = review.getByRole('list', { name: 'Changed files' });
  // Files are listed by folder then name; the first one opens.
  await expect(files.locator('[aria-current="true"]')).toContainText('config.ts');
  await expect(review.locator('[data-diff-line]').first()).toBeVisible();

  await page.keyboard.press('j');
  await expect(files.locator('[aria-current="true"]')).toContainText('dashboard.ts');
  await page.keyboard.press('v');
  await expect(review.getByRole('checkbox', { name: 'Viewed: /src/app/dashboard.ts' })).toHaveAttribute('aria-checked', 'true');

  await page.keyboard.press('n');
  await page.keyboard.press('c');
  const box = review.getByPlaceholder('Write a comment…');
  await expect(box).toBeFocused();
  await box.fill('Needs a test');
  await page.keyboard.press('Control+Enter');
  await expect(review.getByText('Needs a test')).toBeVisible();
  await expect(review).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(review).toBeHidden();
  await expect(row).toBeFocused();
});
