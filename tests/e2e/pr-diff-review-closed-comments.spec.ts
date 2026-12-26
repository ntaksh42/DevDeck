import { expect, test, type Page } from '@playwright/test';

async function openReview(page: Page) {
  await page.goto('/');
  const row = page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true });
  await expect(row).toBeVisible();
  await row.focus();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  await expect(review).toBeFocused();
  await expect(review.getByRole('list', { name: 'Changed files' }).locator('[aria-current="true"]')).toContainText('config.ts');
  return review;
}

test('hides closed comments behind a line mark and keeps them reachable', async ({ page }) => {
  const review = await openReview(page);
  await page.keyboard.press('j');
  const closed = review.getByRole('region', { name: 'Diff', exact: true }).getByText('This constant should be configurable.');
  await expect(closed).toBeVisible();

  await page.keyboard.press('q');
  await expect(closed).toBeHidden();
  const mark = review.getByRole('button', { name: 'Show 1 closed comment' });
  await expect(mark).toBeVisible();
  // Drawn by CSS, so the count never shifts the columns of a commented selection.
  await expect(mark).toHaveText('');

  await mark.click();
  await expect(closed).toBeVisible();
  await review.getByRole('button', { name: 'Hide 1 closed comment' }).click();
  await expect(closed).toBeHidden();

  // The same by keyboard: up to the marked line, then Enter.
  await review.focus();
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(closed).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(closed).toBeHidden();

  await page.keyboard.press('q');
  await expect(closed).toBeVisible();
});

test('keeps the keyboard in the review after Resolve hides a comment', async ({ page }) => {
  const review = await openReview(page);
  await page.keyboard.press('j');
  await page.keyboard.press('q');
  const open = review.getByRole('region', { name: 'Diff', exact: true }).getByText('Could you add a test for the empty case?');
  await expect(open).toBeVisible();
  await review.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(open).toBeHidden();
  await expect(review).toBeFocused();
});

test('keeps an opened closed comment open when its file becomes current on the all-files page', async ({ page }) => {
  const review = await openReview(page);
  await page.keyboard.press('q');
  await page.keyboard.press('a');
  const file = review.getByRole('region', { name: '/src/app/dashboard.ts', exact: true });
  await file.getByRole('button', { name: 'Show 1 closed comment' }).click();
  const closed = file.getByText('This constant should be configurable.');
  await expect(closed).toBeVisible();
  await file.locator('[data-diff-side="right"]').filter({ hasText: 'logger.info' }).first().click();
  await expect(review.locator('[data-diff-file][aria-current="true"]')).toHaveAttribute('data-diff-file', /dashboard\.ts$/);
  await expect(closed).toBeVisible();
});
