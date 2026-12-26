import { expect, test } from '@playwright/test';

// Fails without the fix on Windows only; diffTextSelection.test.ts covers CI.
test('a double-click selects the word without the space after it', async ({ page }) => {
  await page.goto('/');
  const row = page.getByRole('grid', { name: 'My review pull requests' }).getByRole('row', { selected: true });
  await expect(row).toBeVisible();
  await row.focus();
  await page.keyboard.press('v');
  const review = page.getByRole('dialog', { name: /Review files of pull request/ });

  const code = review.locator('[data-diff-code-line]').filter({ hasText: /^\s*(export|import|const) / }).first();
  await expect(code).toBeVisible();
  // The middle of the leading keyword, which a space follows.
  const at = await code.evaluate((cell) => {
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const start = node.textContent!.search(/\S/);
      if (start < 0) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + 2);
      const box = range.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }
    throw new Error('no code text');
  });
  await page.mouse.dblclick(at.x, at.y);

  const selected = await page.evaluate(() => window.getSelection()!.toString());
  expect(selected).toMatch(/^(export|import|const)$/);
});
