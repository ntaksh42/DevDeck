import { expect, test } from '@playwright/test';

test('copies the link to the cursor line and to the file', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  const row = page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true });
  await row.focus();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  await expect(review.locator('[data-diff-line]').first()).toBeVisible();

  // The review opens on a removed line; pick one that exists in the new file.
  await review.locator('[data-diff-side="right"]').first().click();
  await page.keyboard.press('l');
  await expect(review.getByRole('status').filter({ hasText: /^Link to line \d+ copied$/ })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/_a=files&path=.+&line=\d+&lineEnd=\d+/);

  await page.keyboard.press('Shift+L');
  await expect(review.getByText('File link copied')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).not.toContain('&line=');
});
