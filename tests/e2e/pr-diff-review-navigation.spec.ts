import { expect, test } from '@playwright/test';
import { openBigDiff } from './diffScroll';

test('places the target change a third of the way down when jumping with N and P', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 280 });
  await page.goto('/');
  await page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true }).focus();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  const files = review.getByRole('list', { name: 'Changed files' });
  await expect(files.locator('[aria-current="true"]')).toContainText('config.ts');
  await expect(review.locator('[data-diff-line]').first()).toBeVisible();
  // Switch to dashboard.ts (fullFile is on by default, and thread 2 on line 2 + thread 1 + unfolded lines
  // provide ample scroll room both above and below change 1).
  await page.keyboard.press('j');
  await expect(files.locator('[aria-current="true"]')).toContainText('dashboard.ts');
  const pane = review.getByRole('region', { name: 'Diff' }).locator('div.overflow-auto').first();
  const badge = review.locator('[data-change-label]');

  await page.keyboard.press('n');
  await expect(badge).toHaveAttribute('data-change-label', /^2 \/ 2/);

  // Scroll to the bottom, then press P: with block="nearest" change 1 stuck to the top edge;
  // now it lands a third of the way down the diff pane.
  await pane.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await page.keyboard.press('p');
  await expect(badge).toHaveAttribute('data-change-label', /^1 \/ 2/);
  const metricsOnP = await pane.evaluate((el) => {
    const activeRow = el.querySelector<HTMLElement>('[data-diff-cursor="true"]');
    if (!activeRow) return { diff: Infinity, scrollTop: el.scrollTop };
    const paneRect = el.getBoundingClientRect();
    const rowRect = activeRow.getBoundingClientRect();
    return {
      diff: Math.abs(rowRect.top - (paneRect.top + el.clientHeight / 3)),
      scrollTop: el.scrollTop,
    };
  });
  expect(metricsOnP.scrollTop).toBeGreaterThan(20);
  expect(metricsOnP.diff).toBeLessThanOrEqual(3);
});

test('N and P leave the page in place while the next change is in view', async ({ page }) => {
  // The changed lines are 0:20, 0:60, 0:100 and so on.
  const { pane } = await openBigDiff(page, { files: [400], viewport: { width: 1440, height: 600 }, prefs: { split: true, allFiles: true } });
  const cursor = pane.locator('[data-diff-cursor="true"]').last();
  const scrollTop = () => pane.evaluate((el) => el.scrollTop);
  const offPlace = () => cursor.evaluate((row) => {
    const view = row.closest('[data-diff-scroll]')!;
    const box = row.getBoundingClientRect();
    return Math.abs(box.top - view.getBoundingClientRect().top - view.clientHeight / 3);
  });
  let kept = 0;
  let scrolled = 0;
  for (let line = 60; line <= 300; line += 40) {
    const before = await scrollTop();
    await page.keyboard.press('n');
    await expect(cursor).toContainText(`0:${line}`);
    await expect(cursor).toBeInViewport({ ratio: 0.98 });
    if (await scrollTop() === before) kept += 1;
    else {
      scrolled += 1;
      expect(await offPlace()).toBeLessThanOrEqual(3);
    }
  }
  expect(scrolled).toBeGreaterThan(0);
  expect(kept).toBeGreaterThan(0);
});

test('Alt+N pressed again while a file loads does not pass over its comment, and stops at active ones only', async ({ page }) => {
  const { review, pane } = await openBigDiff(page, {
    files: [30, 90, 90], delay: [0, 600, 0], viewport: { width: 1440, height: 600 },
    comments: [{ file: 1, line: 10, resolved: true }, { file: 1, line: 70 }, { file: 2, line: 25 }],
  });
  await page.keyboard.press('Alt+n');
  await expect(review.locator('[data-diff-file][aria-current="true"]')).toContainText('f01.ts');
  await page.keyboard.press('Alt+n');
  await expect(pane.locator('[data-diff-cursor="true"]').last()).toContainText('1:70');
});

test('supports folder auto-expand, Alt+v, R/Alt+r thread keys, E/Alt+e gap fold, sticky scope, and Ctrl+Shift+F PR search', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 320 });
  await page.goto('/');
  await page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true }).focus();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  const files = review.getByRole('list', { name: 'Changed files' });
  await expect(files.locator('[aria-current="true"]')).toContainText('config.ts');
  await expect(review.locator('[data-diff-line]').first()).toBeVisible();

  // 1) Collapsing the active folder hides its rows, and moving files (J) auto-expands it back.
  const folderBtn = review.getByRole('button', { name: /^src\/app/ });
  await folderBtn.click();
  await expect(folderBtn).toHaveAttribute('aria-expanded', 'false');
  await review.focus();
  await page.keyboard.press('j');
  await expect(folderBtn).toHaveAttribute('aria-expanded', 'true');
  await expect(files.locator('[aria-current="true"]')).toContainText('dashboard.ts');

  // 2) Turn off Full file (F) so unchanged lines fold, then E expands and Alt+e folds them back.
  await page.keyboard.press('f');
  await expect(review.getByRole('button', { name: /Show .* unchanged/ }).first()).toBeVisible();
  await page.keyboard.press('e');
  await expect(review.getByRole('button', { name: /Fold .* unchanged/ }).first()).toBeVisible();
  await page.keyboard.press('Alt+e');
  await expect(review.getByRole('button', { name: /Show .* unchanged/ }).first()).toBeVisible();

  // 3) Alt+n jumps to a comment thread; R opens its reply box (even if collapsed), and Alt+r toggles resolution.
  await page.keyboard.press('Alt+n');
  await page.keyboard.press('r');
  const replyInput = review.getByPlaceholder('Reply…');
  await expect(replyInput).toBeFocused();
  await replyInput.fill('Keyboard reply via R');
  await page.keyboard.press('Control+Enter');
  await expect(review.getByRole('region', { name: 'Diff', exact: true }).getByText('Keyboard reply via R')).toBeVisible();
  await expect(review).toBeFocused();

  const unresolvedFooter = review.locator('footer');
  const beforeFooter = await unresolvedFooter.textContent();
  await page.keyboard.press('Alt+r');
  await expect(unresolvedFooter).not.toHaveText(beforeFooter ?? '');

  // 4) Sticky scope header appears while scrolled inside a declaration, and clicking it jumps there.
  await page.keyboard.press('f');
  await expect(review.getByText('{ id: "disk", label: "Disk" }').first()).toBeAttached();
  const pane = review.getByRole('region', { name: 'Diff' }).locator('div.overflow-auto').first();
  await pane.evaluate((el) => {
    const insideWidgets = Array.from(el.querySelectorAll<HTMLElement>('[data-diff-line]')).find((row) =>
      row.textContent?.includes('"disk"'),
    );
    if (insideWidgets) {
      el.scrollTop += insideWidgets.getBoundingClientRect().top - el.getBoundingClientRect().top;
    }
  });
  const stickyScope = review.getByRole('region', { name: 'Current scope' });
  await expect(stickyScope).toBeVisible();
  await expect(stickyScope).toContainText('export const widgets');
  await stickyScope.getByRole('button').click();

  // 5) Alt+v marks current file Viewed and automatically moves to the next unviewed file.
  await review.focus();
  await page.keyboard.press('Alt+v');
  await expect(review.getByRole('checkbox', { name: 'Viewed: /src/app/dashboard.ts' })).toHaveAttribute('aria-checked', 'true');
  await expect(files.locator('[aria-current="true"]')).toContainText('feature-');

  // 6) Ctrl+Shift+F searches across all changed files in the PR and jumps on Enter.
  await page.keyboard.press('Control+Shift+F');
  const prSearch = review.getByRole('complementary', { name: 'Search in PR files' });
  const searchInput = prSearch.getByRole('textbox', { name: 'Search across changed files' });
  await expect(searchInput).toBeFocused();
  await searchInput.fill('summarize');
  await expect(prSearch).toContainText('in 3 files');
  await page.keyboard.press('Enter');
  await expect(files.locator('[aria-current="true"]')).toContainText('config.ts');
  await page.keyboard.press('Escape');
  await expect(prSearch).toBeHidden();
  await expect(review).toBeFocused();
});

test('toggles the file list with Ctrl+B', async ({ page }) => {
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

  await page.keyboard.press('Control+b');
  await expect(files).toBeHidden();
  await page.keyboard.press('Control+b');
  await expect(files).toBeVisible();
});

test('moves the cursor across the split view, and N / P stay on that half', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('prDiffReviewPrefs', JSON.stringify({ version: 3, split: true })));
  await page.goto('/');
  await page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true }).focus();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  const cursor = review.locator('[data-diff-scroll] [data-diff-cursor="true"]');
  const caret = review.locator('[data-diff-scroll] [data-diff-caret="true"]');
  const file = review.getByRole('list', { name: 'Changed files' }).locator('[aria-current="true"]');
  await expect(cursor).toHaveAttribute('data-diff-side', 'left');
  await expect(caret).toHaveCount(1);
  const startX = (await caret.boundingBox())!.x;
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  expect((await caret.boundingBox())!.x).toBeGreaterThan(startX);
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(review.locator('[data-diff-scroll] .diff-range-selected')).toHaveCount(1);
  await page.keyboard.press('Home');
  await expect(review.locator('[data-diff-scroll] .diff-range-selected')).toHaveCount(0);
  expect((await caret.boundingBox())!.x).toBeCloseTo(startX, 1);
  await page.keyboard.press('End');
  expect((await caret.boundingBox())!.x).toBeGreaterThan(startX);
  await page.keyboard.press('Home');
  const first = await cursor.getAttribute('data-diff-line');
  await page.keyboard.press('Alt+ArrowRight');
  await expect(cursor).toHaveAttribute('data-diff-side', 'right');
  const across = await cursor.getAttribute('data-diff-line');
  expect(across).not.toBe(first);
  await page.keyboard.press('n');
  await expect(cursor).not.toHaveAttribute('data-diff-line', across!);
  await expect(cursor).toHaveAttribute('data-diff-side', 'right');
  await page.keyboard.press('n');
  await expect(file).toContainText('dashboard.ts');
  await expect(cursor).toHaveAttribute('data-diff-side', 'right');
  await page.keyboard.press('p');
  await expect(file).toContainText('config.ts');
  await expect(cursor).toHaveAttribute('data-diff-side', 'right');
  await page.keyboard.press('p');
  await expect(cursor).toHaveAttribute('data-diff-line', across!);
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(cursor).toHaveAttribute('data-diff-line', first!);
  // The left half is kept in the next file.
  await page.keyboard.press('n');
  await page.keyboard.press('n');
  await expect(file).toContainText('dashboard.ts');
  await expect(cursor).toHaveAttribute('data-diff-side', 'left');
  // Alt+← / Alt+→ keep a selection of several lines.
  await page.keyboard.press('n');
  await page.keyboard.press('Shift+ArrowDown');
  // An unchanged line shows the cursor on both halves.
  const end = await cursor.first().getAttribute('data-diff-line');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(cursor.first()).toHaveAttribute('data-diff-line', end!);
});

test('Shift+Tab from the review root keeps focus and selection inside the review', async ({ page }) => {
  await page.goto('/');
  const grid = page.getByRole('grid', { name: 'My review pull requests' });
  const row = grid.getByRole('row', { selected: true });
  await row.focus();
  await expect(row.getByText('!101', { exact: true })).toBeVisible();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  await expect(review).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(review.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('j');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(review).toBeHidden();
  await expect(row).toBeFocused();
  await expect(row.getByText('!101', { exact: true })).toBeVisible();
});
