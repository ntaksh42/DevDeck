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

test('jumps and filters in the file review by keyboard', async ({ page }) => {
  await page.goto('/');
  const row = page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true });
  await expect(row).toBeVisible();
  await row.focus();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  await expect(review).toBeFocused();
  const files = review.getByRole('list', { name: 'Changed files' });
  const current = files.locator('[aria-current="true"]');
  await expect(current).toContainText('config.ts');

  // Shift+N goes to the next comment thread, here in the next file.
  await page.keyboard.press('Shift+N');
  await expect(current).toContainText('dashboard.ts');
  await expect(review.getByText('This constant should be configurable.')).toBeVisible();

  // / filters the list by path; Enter opens the first match and hands focus back.
  await page.keyboard.press('/');
  const filter = review.getByRole('searchbox', { name: 'Filter files by path' });
  await expect(filter).toBeFocused();
  await filter.fill('conf');
  await expect(files.getByRole('button', { name: /dashboard\.ts/ })).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(current).toContainText('config.ts');
  await expect(review).toBeFocused();
  await page.keyboard.press('/');
  await page.keyboard.press('Escape');
  await expect(filter).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(review).toBeFocused();

  // Ctrl+P jumps to a file by name.
  await page.keyboard.press('Control+p');
  const goTo = page.getByRole('dialog', { name: 'Go to file' });
  await expect(goTo.getByRole('combobox', { name: 'File name' })).toBeFocused();
  await page.keyboard.type('dash');
  await page.keyboard.press('Enter');
  await expect(goTo).toBeHidden();
  await expect(current).toContainText('dashboard.ts');
  await expect(review).toBeFocused();

  // F shows the whole file, with no folded unchanged lines.
  await page.keyboard.press('f');
  await expect(review.getByRole('checkbox', { name: 'Full file' })).toBeChecked();
  await expect(review.getByRole('button', { name: /unchanged lines/ })).toHaveCount(0);

  // S switches to the split view; the old and new copies of a line sit side by side.
  await page.keyboard.press('s');
  await expect(review.getByRole('button', { name: 'Split', pressed: true })).toBeVisible();
  await expect(review.locator('[data-diff-line-mirror]').first()).toBeVisible();
  // The line between the sides moves from the keyboard too.
  const sides = review.getByRole('separator', { name: 'Resize old and new sides' });
  await sides.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(sides).toHaveAttribute('aria-valuenow', '48');
  await review.focus();
  await page.keyboard.press('s');
  await expect(review.getByRole('button', { name: 'Unified', pressed: true })).toBeVisible();

  // The bar between the panes resizes the file list from the keyboard; \ hides the list.
  const list = review.getByRole('region', { name: 'Changed files' });
  const before = (await list.boundingBox())!.width;
  const splitter = review.getByRole('separator', { name: 'Resize file list' });
  await splitter.focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(async () => (await list.boundingBox())!.width).toBeGreaterThan(before + 50);
  await expect(review).toBeVisible();
  await review.focus();
  await page.keyboard.press('\\');
  await expect(list).toBeHidden();
  await page.keyboard.press('\\');
  await expect(list).toBeVisible();

  // Comment filter hides resolved threads.
  await review.getByRole('combobox', { name: 'Comment filter' }).selectOption('active');
  await expect(review.getByText('This constant should be configurable.')).toBeHidden();
  await expect(review.getByText('Could you add a test for the empty case?')).toBeVisible();
});

test('supports iteration compare, in-file search, folder collapse, file comments, statuses and likes', async ({ page }) => {
  await page.goto('/');
  const row = page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true });
  await expect(row).toBeVisible();
  await row.focus();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  await expect(review).toBeFocused();

  // Ctrl+F opens in-file search and finds text; Esc closes and returns focus.
  await page.keyboard.press('Control+f');
  const findInput = review.getByRole('textbox', { name: 'Find in file' });
  await expect(findInput).toBeFocused();
  await findInput.fill('loadDashboard');
  await expect(review.getByRole('search', { name: 'Find in file' })).toContainText('1 /');
  await page.keyboard.press('Escape');
  await expect(findInput).toBeHidden();
  await expect(review).toBeFocused();

  // Folder collapse hides and restores its files.
  const folderBtn = review.getByRole('button', { name: /src\/app/ });
  await folderBtn.click();
  await expect(folderBtn).toHaveAttribute('aria-expanded', 'false');
  await folderBtn.click();
  await expect(folderBtn).toHaveAttribute('aria-expanded', 'true');

  // Compare changes selector switches to Update 1 and back to All changes.
  const compareSelect = review.getByRole('combobox', { name: 'Compare changes' });
  await compareSelect.selectOption('iter:1');
  await expect(compareSelect).toHaveValue('iter:1');
  await compareSelect.selectOption('all');

  // Shift+C opens a file-level comment composer.
  await review.focus();
  await page.keyboard.press('Shift+C');
  const fileBox = review.getByPlaceholder('Comment on this file…');
  await expect(fileBox).toBeFocused();
  await fileBox.fill('File-level feedback');
  await page.keyboard.press('Control+Enter');
  await expect(review.getByText('File-level feedback')).toBeVisible();

  // Like button toggles on a comment.
  const likeBtn = review.getByRole('button', { name: 'Like comment' }).first();
  await likeBtn.click();
  await expect(review.getByRole('button', { name: 'Unlike comment' }).first()).toBeVisible();

  // N / P step across file boundaries when passing the last/first change.
  const current = review.getByRole('list', { name: 'Changed files' }).locator('[aria-current="true"]');
  await expect(current).toContainText('config.ts');
  await review.focus();
  await page.keyboard.press('n');
  await page.keyboard.press('n');
  await expect(current).toContainText('dashboard.ts');
  await page.keyboard.press('p');
  await expect(current).toContainText('config.ts');
});

test('opens PR and default branch callers and returns to the diff', async ({ page }) => {
  await page.goto('/');
  const row = page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true });
  await row.focus();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  const symbol = review.locator('[title*="loadDashboard"][title*="Shift+F12"]').last();
  await symbol.click();
  const pane = review.getByRole('complementary', { name: '呼び出し元候補' });
  await expect(pane).toBeFocused();
  await expect(pane.locator('mark')).toHaveText('loadDashboard');
  await expect(pane.getByRole('button', { pressed: true })).toContainText('feature-');
  await expect(pane.getByRole('button', {name: /start.ts/})).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(pane.getByRole('button', { pressed: true })).toContainText('main');
  await expect(pane.locator('pre')).toContainText('return loadDashboard(options)');
  await pane.getByRole('button', { name: /feature-/ }).click();
  await expect(pane.locator('pre')).toContainText('loadDashboard({});');
  await page.keyboard.press('Escape');
  await expect(review).toBeFocused();
  await page.keyboard.press('Shift+F12');
  await expect(pane).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(pane).toBeHidden();
});

test('restores a file position and expanded context, but honors explicit change jumps', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 400 });
  await page.goto('/');
  await page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true }).focus();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  const file = review.locator('[aria-current=true]').first();
  const badge = review.locator('[data-change-label]');
  const pane = review.getByRole('region', { name: 'Diff' }).locator('div.overflow-auto').first();
  const gap = review.getByRole('button', { name: /Show .* unchanged/ }).first();
  await expect(review.locator('.diff-code .hljs-keyword').first()).toBeVisible();
  await gap.click();
  await review.getByRole('button', { name: 'Next change', exact: true }).press('Enter');
  await expect(badge).toHaveAttribute('data-change-label', /^2 \/ 2/);
  await expect(badge).toBeVisible();
  await expect(review.getByTitle(/function summarize/)).toBeVisible();
  await pane.evaluate(el => el.scrollTop = 45);
  await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBe(45);
  await page.keyboard.press('j');
  await expect(file).toContainText('dashboard.ts');
  await page.keyboard.press('k');
  await expect(file).toContainText('config.ts');
  await expect(badge).toHaveAttribute('data-change-label', /^2 \/ 2/);
  await expect(gap).toHaveCount(0);
  await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBe(45);
  await review.getByRole('button', { name: 'Previous change', exact: true }).press('Space');
  await expect(badge).toHaveAttribute('data-change-label', /^1 \/ 2/);
  await page.keyboard.press('j');
  await expect(file).toContainText('dashboard.ts');
  await page.keyboard.press('p');
  await expect(file).toContainText('config.ts');
  await expect(badge).toHaveAttribute('data-change-label', /^2 \/ 2/);
  await expect(badge).toBeInViewport();
});
