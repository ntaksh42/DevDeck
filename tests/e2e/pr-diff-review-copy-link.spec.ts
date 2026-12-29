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

test('links a selected range, and only the file for a removed line', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true }).focus();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  const copied = () => page.evaluate(() => navigator.clipboard.readText());

  // config.ts line 1 is unchanged; select it and the line below, from the start of one to the start of the third.
  await review.locator('[data-diff-side="right"]').first().click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('l');
  await expect(review.getByText('Link to lines 1-2 copied')).toBeVisible();
  expect(await copied()).toMatch(/&line=1&lineEnd=2&lineStartColumn=1&lineEndColumn=[1-9]\d+/);

  // Line 6 of the old side was replaced.
  await review.locator('[data-diff-side="left"]').nth(5).click();
  await page.keyboard.press('l');
  await expect(review.getByText('File link copied')).toBeVisible();
  expect(await copied()).not.toContain('&line=');
});
