import { expect, test, type Page } from '@playwright/test';

// The demo pull request with something for every review tool (prDiffShowcase.ts).
async function openReview(page: Page) {
  await page.goto('/');
  const row = page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { name: /Migrate token signing/ });
  await row.click();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request 98/ });
  await expect(review).toBeFocused();
  await expect(review.locator('[data-diff-line]').first()).toBeVisible();
  return review;
}

async function goTo(page: Page, name: string) {
  await page.keyboard.press('Control+p');
  await page.getByRole('combobox', { name: 'File name' }).fill(name);
  await page.keyboard.press('Enter');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });
  await expect(review.locator('[data-diff-file][aria-current="true"]')).toHaveAttribute('data-diff-file', new RegExp(name));
  await expect(review).toBeFocused();
}

test('keeps unsent text, adds a suggestion after it, and sends pending comments with a vote', async ({ page }) => {
  const review = await openReview(page);
  await goTo(page, 'cart.ts');
  const line = review.locator('[data-diff-side="right"]').filter({ hasText: 'log.info("retrying")' }).first();
  await line.click();
  await page.keyboard.press('c');
  const box = review.getByPlaceholder('Write a comment…');
  await box.fill('Use debug here');
  await review.getByRole('button', { name: 'Insert suggestion' }).click();
  await expect(box).toHaveValue(/^Use debug here\n\n```suggestion\n {2}log\.info\("retrying"\);\n```/);
  await box.press('Escape');
  await expect(box).toBeHidden();
  await line.click();
  await page.keyboard.press('c');
  await expect(box).toHaveValue(/^Use debug here/);

  await box.press('Control+Shift+Enter');
  await expect(review.getByText(/Pending · only you see it/)).toBeVisible();
  await expect(review.getByRole('button', { name: 'Submit review (1)' })).toBeVisible();

  await expect(review).toBeFocused();
  await page.keyboard.press('Alt+s');
  const dialog = page.getByRole('dialog', { name: 'Submit review' });
  await expect(dialog.getByRole('radio', { name: 'Keep as is' })).toBeFocused();
  // A click on the text must not hand the vote keys to the diff underneath.
  await dialog.getByRole('heading').click();
  await expect(dialog).toBeFocused();
  await page.keyboard.press('w');
  await expect(dialog.getByRole('radio', { name: 'Wait for author' })).toBeFocused();
  await page.keyboard.press('Shift+Enter');
  await expect(dialog).toBeHidden();
  await expect(review.getByText(/Pending · only you see it/)).toBeHidden();
  await expect(review.getByRole('region', { name: 'Diff', exact: true }).getByText('Use debug here')).toBeVisible();
  await expect(review.getByRole('button', { name: 'Submit review · Wait for author' })).toBeVisible();
});

test('shows my comment with the code then and now, and goes to its line', async ({ page }) => {
  const review = await openReview(page);
  await review.getByRole('button', { name: 'Tools' }).click();
  await review.getByRole('menuitem', { name: 'My comments: then and now' }).click();
  const panel = review.getByRole('complementary', { name: 'My comments' });
  await expect(panel).toBeFocused();
  await expect(panel.getByText('Changed since your comment')).toBeVisible();
  const code = panel.getByLabel('The commented code then and now');
  await expect(code).toContainText('i <= 3');
  await expect(code).toContainText('i < 3');
  await page.keyboard.press('Enter');
  await expect(review.locator('[data-diff-file][aria-current="true"]')).toHaveAttribute('data-diff-file', /cart\.ts$/);
  await expect(review.locator('[data-change-label]').first()).toBeAttached();
  await panel.focus();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(review).toBeFocused();
});

test('finds repeated changes across files', async ({ page }) => {
  const review = await openReview(page);
  await page.keyboard.press('x');
  const repeated = review.getByRole('complementary', { name: 'Repeated changes' });
  await expect(repeated.getByText('formatTitle')).toBeVisible();
  await expect(repeated.getByText(/Also changed in another way · 1/)).toBeVisible();
  await expect(repeated.getByText(/Only this change · 5/)).toBeVisible();
  await repeated.getByRole('checkbox', { name: 'Dim in diff' }).check();
  await repeated.focus();
  await page.keyboard.press('Enter');
  await expect(review.locator('[data-diff-file][aria-current="true"]')).toHaveAttribute('data-diff-file', /receipt\.ts$/);
  await expect(review.locator('[data-diff-line].opacity-40').first()).toBeVisible();
});

test('applies a suggestion after a confirmation', async ({ page }) => {
  const review = await openReview(page);
  await goTo(page, 'money.ts');
  const change = review.getByLabel('Suggested change');
  await expect(change).toContainText('/ 1000');
  await review.getByRole('button', { name: 'Apply' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('source branch');
  await confirm.getByRole('button', { name: 'Commit' }).click();
  await expect(page.getByText(/Suggestion committed as 5a99e57e/)).toBeVisible();
});

test('traces a line, opens a definition, and switches between code and test', async ({ page }) => {
  const review = await openReview(page);
  await goTo(page, 'cart.ts');
  await review.locator('[data-diff-side="right"]').filter({ hasText: 'i < 3' }).first().click();
  await page.keyboard.press('h');
  const history = review.getByRole('complementary', { name: 'Line history' });
  await expect(history.getByText(/!98 Migrate token/)).toBeVisible();
  await expect(history.getByText('It replaced')).toBeVisible();
  await page.keyboard.press('Escape');

  await review.locator('[data-diff-side="right"]').filter({ hasText: 'import { formatAmount }' }).first().click();
  await page.keyboard.press('F12');
  const definition = review.getByRole('complementary', { name: 'Possible definitions' });
  await expect(definition.locator('pre')).toContainText('export function formatAmount');
  await page.keyboard.press('Escape');
  await expect(review).toBeFocused();

  await page.keyboard.press('t');
  await expect(review.locator('[data-diff-file][aria-current="true"]')).toHaveAttribute('data-diff-file', /cart\.test\.ts$/);
  await page.keyboard.press('t');
  await expect(review.locator('[data-diff-file][aria-current="true"]')).toHaveAttribute('data-diff-file', /cart\.ts$/);
});

test('looks up the definition of the name that was clicked', async ({ page }) => {
  const review = await openReview(page);
  await goTo(page, 'cart.ts');
  const row = review.locator('[data-diff-side="right"]').filter({ hasText: 'import { formatAmount }' }).first();
  await row.click();
  // The end of the name, found by its place on screen.
  const at = await row.locator('[data-diff-code-line]').evaluate((cell, name) => {
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const start = node.textContent!.indexOf(name);
      if (start < 0) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + name.length);
      const box = range.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }
    return null;
  }, 'money');
  await page.mouse.click(at!.x, at!.y);
  await page.keyboard.press('F12');
  await expect(review.getByRole('complementary', { name: 'Possible definitions' })).toContainText('Possible definitions · money');
});

test('marks a line to check later and finds it again after reopening', async ({ page }) => {
  let review = await openReview(page);
  await goTo(page, 'cart.ts');
  await review.locator('[data-diff-side="right"]').filter({ hasText: 'api.send' }).first().click();
  await page.keyboard.press('b');
  await expect(review.getByRole('textbox', { name: 'Note to self' })).toBeFocused();
  await page.keyboard.type('ask about the order');
  await page.keyboard.press('Enter');
  await expect(review).toBeFocused();
  review = await openReview(page);
  await page.keyboard.press('Alt+b');
  const later = review.getByRole('complementary', { name: 'Check later' });
  await expect(later.getByText('ask about the order')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(review.getByRole('textbox', { name: 'Note to self' })).toHaveValue('ask about the order');
});

test('shows Markdown as it reads and the missing final newline', async ({ page }) => {
  const review = await openReview(page);
  await goTo(page, 'README.md');
  await expect(review.getByRole('img', { name: 'No newline at end of file' })).toBeVisible();
  await page.keyboard.press('g');
  const rendered = review.getByLabel('Rendered Markdown diff');
  await expect(rendered.getByRole('heading', { name: 'Checkout' }).first()).toBeVisible();
  await expect(rendered.locator('strong', { hasText: 'three' })).toBeVisible();
});

test('reads all files on one page with the same keys', async ({ page }) => {
  const review = await openReview(page);
  await page.keyboard.press('a');
  const cart = review.getByRole('region', { name: '/mobile/checkout/cart.ts', exact: true });
  const current = review.locator('[data-diff-file][aria-current="true"]');
  await expect(cart).toBeVisible();
  await cart.getByRole('button', { name: 'Fold /mobile/checkout/cart.ts' }).click();
  await goTo(page, 'cart.ts');
  await expect(cart).toBeInViewport();
  await expect(cart.locator('[data-diff-line]').first()).toBeVisible();
  await page.keyboard.press('j');
  await expect(current).toHaveAttribute('data-diff-file', /money\.ts$/);
  await page.keyboard.press('k');
  await expect(current).toHaveAttribute('data-diff-file', /cart\.ts$/);

  // A click in another file moves the cursor there, and C comments on that line.
  const receipt = review.getByRole('region', { name: '/mobile/checkout/receipt.ts', exact: true });
  await receipt.locator('[data-diff-side="right"]').filter({ hasText: 'label2 =' }).first().click();
  await expect(current).toHaveAttribute('data-diff-file', /receipt\.ts$/);
  await review.focus();
  await page.keyboard.press('c');
  await receipt.getByPlaceholder('Write a comment…').fill('Second label');
  await page.keyboard.press('Control+Enter');
  await expect(receipt.getByText('Second label')).toBeVisible();

  // Scrolling by hand moves the current file along.
  await review.locator('[data-diff-scroll]').hover();
  await page.mouse.wheel(0, -20_000);
  await expect(current).not.toHaveAttribute('data-diff-file', /receipt\.ts$/);
});

test('shows the files as nested folders, and finds a comment with Ctrl+M', async ({ page }) => {
  const review = await openReview(page);
  const files = review.getByRole('list', { name: 'Changed files' });
  const names = files.locator('[data-diff-file], button[aria-expanded]');
  // Folders come first at every level, and each shows only its own name.
  // A file's line counts follow once it has been read.
  expect((await names.allTextContents()).slice(0, 4).map((name) => name.replace(/(\+\d+)?(−\d+)?$/, ''))).toEqual(['mobile', 'checkout', 'tests', 'cart.test.ts']);
  await expect(files.getByRole('button', { name: 'package-lock.json' })).toBeVisible();

  // A file shows how many active comments it has, not the comments.
  await expect(files.getByTitle('1 active comment', { exact: true }).first()).toBeVisible();
  await expect(files.getByText('Two decimals are enough here.')).toHaveCount(0);

  await page.keyboard.press('Control+m');
  const box = review.getByRole('combobox', { name: 'File name' });
  await expect(box).toHaveValue('>');
  await page.keyboard.type('two dec');
  await expect(box).toHaveValue('>two dec');
  await expect(review.getByRole('listbox', { name: 'Matching files' }).getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(box).toBeHidden();
  await expect(review).toBeFocused();
  await expect(review.locator('[data-diff-file][aria-current="true"]')).toHaveAttribute('data-diff-file', /money\.ts$/);
  await expect(review.locator('[data-diff-cursor="true"]').first()).toContainText('rounded');
});

test('folds every comment to one line with Z, and R still opens the reply box', async ({ page }) => {
  const review = await openReview(page);
  await goTo(page, 'cart.ts');
  // The automatic review's findings stay in the Result tab.
  await expect(review.getByText(/Automatic review/)).toHaveCount(0);
  const line = review.locator('[data-diff-side="right"]').filter({ hasText: 'i < 3' }).first();
  await line.click();
  await page.keyboard.press('c');
  await review.getByPlaceholder('Write a comment…').fill('Kept for later');
  await page.keyboard.press('Control+Shift+Enter');
  await expect(review.getByText(/Pending · only you see it/)).toBeVisible();
  await expect(review.getByRole('button', { name: 'Reply', exact: true })).toBeVisible();

  // The box hands focus back a moment after it closes; a key before that is lost.
  await expect(review).toBeFocused();
  await page.keyboard.press('z');
  await expect(review.getByRole('button', { name: 'Reply', exact: true })).toBeHidden();
  await expect(review.getByRole('region', { name: 'Diff', exact: true }).getByText('This runs four times, not three. Is that intended?')).toBeVisible();
  await expect(review.getByText(/Pending · only you see it/)).toBeHidden();
  await expect(review.getByText('Kept for later')).toBeVisible();
  // Files opened later are folded too.
  await goTo(page, 'money.ts');
  await expect(review.getByRole('button', { name: 'Expand thread' })).toBeVisible();

  await goTo(page, 'cart.ts');
  await line.click();
  await page.keyboard.press('r');
  await expect(review.getByPlaceholder('Reply…')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(review).toBeFocused();
  await page.keyboard.press('z');
  await expect(review.getByText(/Pending · only you see it/)).toBeVisible();
  await expect(review.getByRole('button', { name: 'Collapse thread' })).toBeVisible();

  // Folding from the menu keeps the card being edited, text and all.
  await review.getByRole('button', { name: 'Edit', exact: true }).last().click();
  const edit = review.getByPlaceholder('Edit pending comment…');
  await edit.fill('Half a thought');
  await review.getByRole('button', { name: /^View\b/ }).click();
  await page.getByRole('menuitemcheckbox', { name: /Fold comments/ }).click();
  await page.keyboard.press('Escape');
  await expect(review.getByRole('button', { name: 'Expand thread' })).toBeVisible();
  await expect(edit).toHaveValue('Half a thought');
});

test('folds a new check-later mark once the caret has left it', async ({ page }) => {
  const review = await openReview(page);
  await goTo(page, 'receipt.ts');
  const lines = review.locator('[data-diff-side="right"]');
  await lines.nth(1).click();
  await page.keyboard.press('b');
  await expect(review.getByLabel('Note to self')).toBeFocused();
  await lines.nth(3).click();
  await review.focus();
  await page.keyboard.press('z');
  await expect(review.getByLabel('Note to self')).toBeHidden();
  await expect(review.getByRole('button', { name: 'Expand note' })).toBeVisible();
});

test('asks the agent about the selected lines beside the diff', async ({ page }) => {
  const review = await openReview(page);
  await goTo(page, 'cart.ts');
  await review.locator('[data-diff-side="right"]').filter({ hasText: 'i < 3' }).first().click();
  await page.keyboard.press('i');
  const agent = review.getByRole('complementary', { name: 'Agent' });
  await expect(agent).toContainText('cart.ts:7');
  await expect(agent.getByRole('textbox').first()).toBeFocused();
});

test('groups the tools with their keys in the Tools menu, and steps through commits', async ({ page }) => {
  const review = await openReview(page);
  await review.getByRole('button', { name: 'Tools' }).focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'Review tools' });
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await expect(menu.getByRole('menuitem')).toHaveCount(11);
  await expect(menu.getByRole('menuitem', { name: /PR comments/ })).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem').nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(review).toBeFocused();
  // A tool run from the menu keeps the focus it takes.
  await review.getByRole('button', { name: 'Tools' }).click();
  await menu.getByRole('menuitem', { name: /My comments/ }).click();
  const mine = review.getByRole('complementary', { name: 'My comments' });
  await page.waitForTimeout(200);
  await expect(mine).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(review).toBeFocused();
  await page.keyboard.press('.');
  await expect(review.getByRole('combobox', { name: 'Compare changes' })).toHaveValue(/^commit:c3d4/);
  await page.keyboard.press('.');
  await expect(review.getByRole('combobox', { name: 'Compare changes' })).toHaveValue(/^commit:b2c3/);
});

test('keeps a text selection when the syntax colors arrive after it', async ({ page }) => {
  // Hold the highlighter back until something is selected.
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/syntax\.worker/, async (route) => { await held; await route.continue(); });
  const review = await openReview(page);
  await goTo(page, 'cart.ts');
  const code = review.locator('[data-diff-side="right"] .diff-code').filter({ hasText: 'export function retry' });
  await code.dblclick({ position: { x: 20, y: 8 } });
  const selected = () => page.evaluate(() => getSelection()?.toString().trim());
  expect(await selected()).toBe('export');
  const answered = page.waitForResponse(/syntax\.worker/);
  release();
  await answered;
  await page.waitForTimeout(1500);
  expect(await selected()).toBe('export');
  await expect(code.locator('.shiki-token')).toHaveCount(0);
  await code.click();
  await expect(code.locator('.shiki-token').first()).toBeAttached();
});

test('shows code moved to another file as plain removed and added lines', async ({ page }) => {
  const review = await openReview(page);
  await goTo(page, 'money.ts');
  const arrived = review.locator('[data-diff-line]').filter({ hasText: 'const sign' });
  await expect(arrived).toContainText('+');
  await expect(arrived).not.toHaveAttribute('title', /Moved/);
  await goTo(page, 'cart.ts');
  await expect(review.getByText(/lines? (removed|added)/)).toHaveCount(0);
  await expect(review.getByRole('button', { name: /moved to/ })).toHaveCount(0);
});

test('marks a file viewed and opens the next one from the file header', async ({ page }) => {
  const review = await openReview(page);
  await goTo(page, 'cart.ts');
  await review.getByRole('button', { name: /Next file/ }).click();
  await expect(review.locator('[data-diff-file][aria-current="true"]')).toHaveAttribute('data-diff-file', /money\.ts$/);
  await expect(review.getByRole('checkbox', { name: 'Viewed: /mobile/checkout/cart.ts' })).toHaveAttribute('aria-checked', 'true');
  // Back on the review, so Enter cannot mark the next file unread.
  await expect(review).toBeFocused();
});

test('lines the overview up with a diff that fits on screen', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  const review = await openReview(page);
  await goTo(page, 'receipt.ts');
  const row = review.locator('[data-diff-side="left"]').nth(1);
  const mark = review.locator('[data-diff-overview] [data-lane="del"] > span').first();
  // Either has no box while the rows are drawn anew.
  const top = async (of: typeof row) => (await of.boundingBox())?.y ?? NaN;
  await expect.poll(async () => Math.abs((await top(mark)) - (await top(row)))).toBeLessThan(2);
});

test('keeps the comment count and whole key hints in view, and F1 lists all keys', async ({ page }) => {
  const review = await openReview(page);
  for (const width of [1000, 1600, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(review.getByText(/\d+ active comments?/)).toBeInViewport({ ratio: 1 });
  }
  await review.focus();
  await page.keyboard.press('F1');
  const help = page.getByText('PR file review', { exact: true });
  await expect(help).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();
  await expect(review).toBeFocused();
});
test('filters by review status and advances through unviewed files with the keyboard', async ({ page }) => {
  const review = await openReview(page);
  await goTo(page, 'cart.ts');
  const filters = review.getByRole('button', { name: 'Filters', exact: true });
  const popup = review.getByRole('dialog', { name: 'File filters' });
  await filters.focus();
  await page.keyboard.press('Enter');
  await expect(popup.getByRole('button', { name: 'All' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await page.keyboard.press('Escape');
  await expect(filters).toBeFocused();
  await review.getByRole('button', { name: /Next file/ }).focus();
  await page.keyboard.press('Enter');
  await expect(review).toBeFocused();
  await expect(review.locator('[data-diff-file][aria-current="true"]')).toHaveAttribute('data-diff-file', /money\.ts$/);
  await expect(review.getByText('11 / 12 files', { exact: true })).toBeVisible();
  await filters.click();
  await popup.getByRole('button', { name: 'Viewed', exact: true }).click();
  await popup.getByRole('button', { name: 'Done' }).click();
  await expect(review.locator('[data-diff-file]')).toHaveCount(1);
  await filters.click();
  await popup.getByRole('button', { name: 'Reset' }).click();
  await popup.getByRole('button', { name: 'Done' }).click();
  await expect(review.getByText('12 files', { exact: true }).first()).toBeVisible();
});

test('keeps the file name readable beside a panel, with the buttons in a menu', async ({ page }) => {
  const review = await openReview(page);
  await goTo(page, 'receipt.ts');
  await review.getByRole('button', { name: 'Tools' }).click();
  await review.getByRole('menuitem', { name: 'My comments: then and now' }).click();
  for (const width of [1100, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    const name = review.locator('section[aria-label="Diff"] [title="/mobile/checkout/receipt.ts"]').first();
    await expect.poll(async () => (await name.boundingBox())!.width).toBeGreaterThan(50);
    await expect(name).toBeInViewport({ ratio: 1 });
  }
  await page.keyboard.press('Escape');
  await expect(review).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 800 });
  await review.getByRole('button', { name: 'More file actions' }).focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'File actions' });
  await expect(menu.getByRole('menuitem', { name: /Find in file/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(review).toBeFocused();
  await review.getByRole('button', { name: 'More file actions' }).click();
  await menu.getByRole('menuitem', { name: /Find in file/ }).click();
  await expect(review.getByRole('textbox', { name: 'Find in file' })).toBeFocused();
});

test('steps through the active comments from the count, and starts over after the last', async ({ page }) => {
  const review = await openReview(page);
  await goTo(page, 'receipt.ts');
  const count = review.getByRole('button', { name: /3 active comments/ });
  const current = review.locator('[data-diff-file][aria-current="true"]');
  const visited: string[] = [];
  for (let step = 0; step < 4; step += 1) {
    const before = await current.getAttribute('data-diff-file');
    await count.click();
    await expect(current).not.toHaveAttribute('data-diff-file', before!);
    visited.push((await current.getAttribute('data-diff-file'))!);
    await expect(review).toBeFocused();
  }
  expect(new Set(visited).size).toBe(3);
  expect(visited[3]).toBe(visited[0]);
});

test('keeps wrapped rows in place when the syntax colors arrive', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('prDiffReviewPrefs', JSON.stringify({ version: 3, wrapLines: true })));
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/syntax\.worker/, async (route) => { await held; await route.continue(); });
  await page.setViewportSize({ width: 1180, height: 800 });
  const review = await openReview(page);
  await goTo(page, 'receipt.ts');
  const rows = review.locator('[data-diff-side="right"]');
  const heights = () => rows.evaluateAll((all) => all.map((row) => Math.round(row.getBoundingClientRect().height)));
  // Once the rows are drawn, some of them wrapped.
  await expect.poll(async () => new Set(await heights()).size).toBeGreaterThan(1);
  const before = await heights();
  release();
  await expect(review.locator('.shiki-token').first()).toBeAttached();
  expect(await heights()).toEqual(before);
});
