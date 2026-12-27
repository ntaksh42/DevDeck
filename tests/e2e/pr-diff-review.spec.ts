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
  await page.keyboard.press('Control+b');
  await expect(files).toBeVisible();
  await box.fill('Needs a test');
  await page.keyboard.press('Control+Enter');
  await expect(review.getByRole('region', { name: 'Diff', exact: true }).getByText('Needs a test')).toBeVisible();
  await expect(review).toBeFocused();

  // Leaving takes Esc twice, so one stray Esc keeps the review open.
  await page.keyboard.press('Escape');
  await expect(review.getByText('Press Esc again to leave the review')).toBeVisible();
  await expect(review).toBeVisible();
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
  await expect(review.getByRole('region', { name: 'Diff', exact: true }).getByText('This constant should be configurable.')).toBeVisible();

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

  // The whole file and the split view are the defaults; F folds unchanged lines.
  const viewMenu = async (checked: 'true' | 'false') => {
    const btn = review.getByRole('button', { name: /^View\b/ });
    await btn.click(); await expect(review.getByRole('menuitemcheckbox', { name: /Full file/ })).toHaveAttribute('aria-checked', checked); await page.keyboard.press('Escape'); await expect(btn).toBeFocused();
  };
  await viewMenu('true'); await page.keyboard.press('f'); await viewMenu('false'); await page.keyboard.press('f'); await viewMenu('true');
  await expect(review.getByRole('button', { name: /unchanged lines/ })).toHaveCount(0);

  // D switches between unified and split; the old and new copies of a line sit side by side.
  await page.keyboard.press('d');
  await expect(review.getByRole('button', { name: 'Unified', pressed: true })).toBeVisible();
  await page.keyboard.press('d');
  await expect(review.getByRole('button', { name: 'Split', pressed: true })).toBeVisible();
  await expect(review.locator('[data-diff-line-mirror]').first()).toBeVisible();
  // The line between the sides moves from the keyboard too.
  const sides = review.getByRole('separator', { name: 'Resize old and new sides' });
  await sides.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(sides).toHaveAttribute('aria-valuenow', '48');
  await review.focus();
  await page.keyboard.press('d');
  await expect(review.getByRole('button', { name: 'Unified', pressed: true })).toBeVisible();

  // The bar between the panes resizes the file list from the keyboard; Ctrl+B hides the list.
  const list = review.getByRole('region', { name: 'Changed files' });
  const before = (await list.boundingBox())!.width;
  const splitter = review.getByRole('separator', { name: 'Resize file list' });
  await splitter.focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(async () => (await list.boundingBox())!.width).toBeGreaterThan(before + 50);
  await expect(review).toBeVisible();
  await review.focus();
  await page.keyboard.press('Control+b');
  await expect(list).toBeHidden();
  await page.keyboard.press('Control+b');
  await expect(list).toBeVisible();

  // Comment filter (in View menu) hides resolved threads.
  await review.getByRole('button', { name: /^View\b/ }).click(); await review.getByRole('menuitemradio', { name: 'Active comments' }).click(); await page.keyboard.press('Escape');
  await expect(review.getByRole('region', { name: 'Diff', exact: true }).getByText('This constant should be configurable.')).toBeHidden();
  await expect(review.getByRole('region', { name: 'Diff', exact: true }).getByText('Could you add a test for the empty case?')).toBeVisible();
});

function selectWord(element: Element, word: string) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const text = node.textContent ?? '';
    const match = word || text.match(/[a-z]{4,}/i)?.[0];
    if (!match || !text.includes(match)) continue;
    const start = text.indexOf(match);
    window.getSelection()!.setBaseAndExtent(node, start, node, start + match.length);
    return match;
  }
  throw new Error('Missing text');
}

test('Ctrl+F fills the folded review filter from selected text', async ({ page }) => {
  await page.goto('/');
  const row = page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true });
  await row.focus();
  const word = await page.locator('h2[title]').first().evaluate(selectWord, '');
  await page.keyboard.press('Control+f');
  const filter = page.locator('[data-filter-reveal=true] input');
  await expect(filter).toBeFocused();
  await expect(filter).toHaveValue(word);
});

test('supports iteration compare, in-file search, folder collapse, file comments, statuses and likes', async ({ page }) => {
  await page.goto('/');
  const row = page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true });
  await expect(row).toBeVisible();
  await row.focus();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  await expect(review).toBeFocused();

  await review.locator('[data-diff-line]').filter({ hasText: 'function loadDashboard' }).first().evaluate(selectWord, 'loadDashboard');
  // Ctrl+F opens in-file search and finds text; Esc closes and returns focus.
  await page.keyboard.press('Control+f');
  const findInput = review.getByRole('textbox', { name: 'Find in file' });
  await expect(findInput).toBeFocused();
  await expect(findInput).toHaveValue('loadDashboard');
  await expect(review.getByRole('search', { name: 'Find in file' })).toContainText('1 /');
  await page.keyboard.press('Escape');
  await expect(findInput).toBeHidden();
  await expect(review).toBeFocused();

  // Folder collapse hides and restores its files.
  const folderBtn = review.getByRole('button', { name: /^src\/app/ });
  await folderBtn.click();
  await expect(folderBtn).toHaveAttribute('aria-expanded', 'false');
  await folderBtn.click();
  await expect(folderBtn).toHaveAttribute('aria-expanded', 'true');

  // A folder's checkbox, or V on its row, marks every file under it.
  const folderBox = review.getByRole('checkbox', { name: 'Viewed folder: src/app' });
  const firstFile = review.getByRole('checkbox', { name: 'Viewed: /src/app/config.ts' });
  await folderBtn.press('v');
  await expect(folderBox).toHaveAttribute('aria-checked', 'true');
  await expect(review.getByRole('checkbox', { name: /^Viewed: /, checked: true })).toHaveCount(3);
  await firstFile.click();
  await expect(folderBox).toHaveAttribute('aria-checked', 'mixed');
  await folderBox.press('Space');
  await expect(folderBox).toHaveAttribute('aria-checked', 'true');
  await folderBox.press('Space');
  await expect(folderBox).toHaveAttribute('aria-checked', 'false');
  await folderBox.press('v');
  await expect(folderBox).toHaveAttribute('aria-checked', 'true');
  await folderBox.press('v');
  await expect(folderBox).toHaveAttribute('aria-checked', 'false');

  // Compare changes selector switches to Update 1 and back to All changes.
  const compareSelect = review.getByRole('combobox', { name: 'Compare changes' });
  await compareSelect.selectOption('iter:1');
  await expect(compareSelect).toHaveValue('iter:1');
  // Update 1 has no config.ts. Let it load fully before switching back.
  const selectedFile = review.locator('[data-diff-file][aria-current=true]');
  await expect(selectedFile).toContainText('dashboard.ts');
  await compareSelect.selectOption('all');

  await expect(selectedFile).toContainText('config.ts');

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
  await expect(review.getByRole('complementary', { name: 'Possible callers' })).toBeHidden();
  await symbol.dblclick();
  expect(await page.evaluate(() => getSelection()?.toString())).toContain('loadDashboard');
  await expect(review.getByRole('complementary', { name: 'Possible callers' })).toBeHidden();
  await symbol.click({ modifiers: ['ControlOrMeta'] });
  const pane = review.getByRole('complementary', { name: 'Possible callers' });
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
  await expect(review.locator('.diff-code .shiki-token').first()).toBeVisible();
  await page.keyboard.press('d');
  await page.keyboard.press('f');
  await gap.click();
  await review.focus();
  // The overview ruler has a lane per side and a box over the part on screen.
  const ruler = review.locator('[data-diff-overview]');
  await expect(ruler.locator('[data-lane="del"] > span').first()).toBeVisible();
  await expect(ruler.locator('[data-lane="add"] > span').first()).toBeVisible();
  const box = ruler.locator('[data-viewport]');
  await pane.evaluate(el => el.scrollTop = 0);
  const top = (await box.boundingBox())!.y;
  await pane.evaluate(el => el.scrollTop = el.scrollHeight);
  await expect.poll(async () => (await box.boundingBox())!.y).toBeGreaterThan(top);
  await pane.evaluate(el => el.scrollTop = 0);
  await review.focus();
  await page.keyboard.press('n');
  await expect(badge).toHaveAttribute('data-change-label', /^2 \/ 2/);
  await expect(review.locator('[data-diff-cursor="true"]').first()).toBeInViewport();
  await pane.evaluate(el => el.scrollTop = 45);
  await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBe(45);
  await page.keyboard.press('j');
  await expect(file).toContainText('dashboard.ts');
  await page.keyboard.press('k');
  await expect(file).toContainText('config.ts');
  await expect(badge).toHaveAttribute('data-change-label', /^2 \/ 2/);
  await expect(gap).toHaveCount(0);
  await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBe(45);
  await page.keyboard.press('p');
  await expect(badge).toHaveAttribute('data-change-label', /^1 \/ 2/);
  await page.keyboard.press('j');
  await expect(file).toContainText('dashboard.ts');
  await page.keyboard.press('p');
  await expect(file).toContainText('config.ts');
  await expect(badge).toHaveAttribute('data-change-label', /^2 \/ 2/);
  await expect(review.locator('[data-diff-cursor="true"]').first()).toBeInViewport();
});

test('highlights only search text across tokens and both split panes', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true }).focus();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  await expect(review.locator('.diff-code .shiki-token').first()).toBeVisible();
  const mirror = review.locator('[data-diff-line-mirror]').first();
  await expect(mirror).toBeVisible();
  await page.keyboard.press('Control+f');
  const input = review.getByRole('textbox', { name: 'Find in file' });
  await input.fill('import');
  const active = review.locator('.diff-code mark[aria-current]');
  await expect(active).toHaveText(['import', 'import']);
  await expect(active.first()).toHaveCSS('background-color', 'rgb(255, 173, 66)');
  await expect(active.first()).toHaveCSS('outline-color', 'rgb(113, 54, 0)');
  await expect(mirror).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(review.locator('.diff-code mark:not([aria-current])').first()).toHaveCSS('background-color', 'rgb(255, 235, 112)');
  await input.fill('t');
  const first = await active.first().boundingBox();
  await input.press('Enter');
  await expect(mirror.locator('mark[aria-current]')).toHaveText('t');
  expect((await active.first().boundingBox())!.x).toBeGreaterThan(first!.x);
  await input.press('Shift+Enter');
  await expect(mirror.locator('mark').first()).toHaveAttribute('aria-current', 'true');
  // Before / After limit the search to one side, unchanged lines included.
  const scope = review.getByRole('group', { name: 'Search scope' });
  await input.fill('import');
  await scope.getByRole('button', { name: 'After' }).press('Enter');
  await expect(active).toHaveCount(1);
  await expect(mirror.locator('mark[aria-current]')).toHaveCount(1);
  await scope.getByRole('button', { name: 'Before' }).press('Space');
  await expect(active).toHaveCount(1);
  await expect(mirror.locator('mark')).toHaveCount(0);
  await input.fill('options: Dashboard');
  await expect(review.getByRole('search')).toContainText('No matches');
  await scope.getByRole('button', { name: 'Both' }).click();
  await expect(active).toHaveText('options: Dashboard');
  await input.fill('function load');
  await expect(active).toHaveText('function load');
  const row = active.locator('xpath=ancestor::*[@data-diff-line]');
  const background = await row.evaluate(el => getComputedStyle(el).backgroundColor);
  await input.press('Escape');
  await expect(review.locator('.diff-code mark')).toHaveCount(0);
  await expect(review.locator('[data-diff-line]').filter({ hasText: 'function loadDashboard' }).first()).toHaveCSS('background-color', background);
});

test('comments on either side of an unchanged line in the split view', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true }).focus();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  await expect(review.locator('.diff-code .shiki-token').first()).toBeVisible();
  const before = review.locator('[data-diff-side="left"]').filter({ hasText: 'const logger' });
  const box = review.getByPlaceholder('Write a comment…');

  // Shift+← / Shift+→ pick the side of an unchanged line from the keyboard.
  // Click the line number, away from the code text.
  await before.click({ position: { x: 8, y: 6 } });
  await page.keyboard.press('c');
  await expect(review.getByText(/New comment on line 4 \(before\)/)).toBeVisible();
  await box.fill('On the old file');
  await page.keyboard.press('Control+Enter');
  await expect(review.getByRole('region', { name: 'Diff', exact: true }).getByText('On the old file')).toBeVisible();
  await expect(review).toBeFocused();
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('c');
  await expect(review.getByText('New comment on line 4', { exact: true })).toBeVisible();
  await box.fill('On the new file');
  await page.keyboard.press('Control+Enter');

  // Each thread sits under its own half.
  await expect(review.getByRole('region', { name: 'Diff', exact: true }).getByText('On the new file')).toBeVisible();
  await expect(review).toBeFocused();
  await expect(review.getByRole('region', { name: 'Diff', exact: true }).getByText('On the old file')).toBeVisible();
  const middle = (await review.getByRole('separator', { name: 'Resize old and new sides' }).boundingBox())!.x;
  await expect.poll(async () => (await review.getByRole('region', { name: 'Diff', exact: true }).getByText('On the old file').boundingBox())?.x).toBeLessThan(middle);
  await expect.poll(async () => (await review.getByRole('region', { name: 'Diff', exact: true }).getByText('On the new file').boundingBox())?.x).toBeGreaterThan(middle);
});

test('Esc cancels an open comment box before it leaves, and the box opens fully in view', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto('/');
  await page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true }).focus();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  await expect(review.locator('.diff-code .shiki-token').first()).toBeVisible();

  // A line near the bottom: the box and its buttons still come into view.
  await review.locator('[data-diff-side="left"]').nth(24).click({ position: { x: 8, y: 6 } });
  await page.keyboard.press('c');
  const box = review.getByPlaceholder('Write a comment…');
  await expect(box).toBeFocused();
  await expect(review.getByRole('button', { name: 'Comment', exact: true })).toBeInViewport({ ratio: 1 });

  // Esc from outside the box cancels it too, and does not leave.
  await review.focus();
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await expect(review).toBeFocused();

  // Closing a reply box with Esc keeps focus in the review.
  await page.keyboard.press('Shift+N');
  await review.getByRole('button', { name: 'Reply', exact: true }).first().click();
  await page.keyboard.press('Escape');
  await expect(review).toBeFocused();
  // A reply box left behind still closes before anything leaves.
  await review.getByRole('button', { name: 'Reply', exact: true }).first().click();
  await review.focus();
  await page.keyboard.press('Escape');
  await expect(review.getByPlaceholder('Reply…')).toBeHidden();
  await expect(review.getByText('Press Esc again to leave the review')).toBeHidden();

  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(review).toBeHidden();
});

test('keeps the selected text marked while its comment is being written', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true }).focus();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  await expect(review.locator('.diff-code .shiki-token').first()).toBeVisible();
  const line = review.locator('[data-diff-line-mirror]').filter({ hasText: 'const logger' });
  // Select "const" on the new side.
  await line.locator('.diff-code').evaluate((cell) => {
    const text = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT).nextNode()!;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, text.textContent!.length);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    cell.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.keyboard.press('c');
  await expect(review.getByPlaceholder('Write a comment…')).toBeFocused();
  await expect(line.locator('.diff-selected')).toHaveText('const');
  await expect(review.locator('.diff-selected')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(review.locator('.diff-selected')).toHaveCount(0);
});

test('offers the people on the PR first as soon as @ is typed', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true }).focus();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  await expect(review.locator('.diff-code .shiki-token').first()).toBeVisible();
  await page.keyboard.press('c');
  const box = review.getByPlaceholder('Write a comment…');
  // Esc closes only the list; the draft stays.
  await box.pressSequentially('note @');
  await expect(page.getByRole('button', { name: /@contoso\.example/ }).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /@contoso\.example/ })).toHaveCount(0);
  await expect(box).toHaveValue('note @');
  await box.fill('');
  await box.pressSequentially('@');
  const people = page.getByRole('button', { name: /@contoso\.example/ });
  await expect(people.first()).toContainText('Riley Reviewer');
  await expect(people).toHaveCount(5);
  await box.pressSequentially('bo');
  await expect(people).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(box).toHaveValue('@Bob Tanaka ');
});

test('opens PR-wide comments from the file list and returns to the diff', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true }).press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  const general = review.getByRole('button', { name: /Overview/ });
  const diff = review.getByRole('region', { name: 'Diff', exact: true });
  await expect(diff).toBeVisible();
  await page.keyboard.press('Alt+o');
  await expect(review.getByRole('region', { name: 'Overview' })).toBeFocused();
  await page.keyboard.press('Alt+o');
  await expect(review).toBeFocused();
  await expect(diff).toBeVisible();
  await general.press('Enter');
  await expect(review.getByRole('region', { name: 'Overview' })).toBeFocused();
  await expect(diff).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(diff).toBeVisible();
  await general.click();
  await review.locator('[data-diff-file]').first().click();
  await expect(diff).toBeVisible();
});
