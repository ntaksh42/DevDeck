import {test,expect} from '@playwright/test';

test.use({ viewport: { width: 1800, height: 950 } });

for (const name of ['My review pull requests', 'My pull requests']) {
  test(name + ' returns from linked work to the current PR', async ({ page }) => {
    await page.goto('/');
    if (name === 'My pull requests') {
      await page.getByRole('complementary').first().getByRole('button', { name: /^My Pull Requests/ }).click();
    }
    const rows = page.getByRole('grid', { name }).getByRole('row');
    await rows.first().focus();
    await page.keyboard.press('Shift+ArrowDown');
    await expect(rows.nth(1)).toBeFocused();
    await page.keyboard.press('t');
    const items = page.getByRole('radiogroup', { name: 'Linked work items' }).getByRole('radio');
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(rows.nth(1)).toBeFocused();
    const preview = page.locator('[data-linked-work-items] [data-primary-preview="true"]').first();
    // The preview is replaced while its item loads, and focusing a replaced element does nothing.
    await expect(async () => {
      await preview.focus();
      await expect(preview).toBeFocused({ timeout: 500 });
    }).toPass();
    await page.keyboard.press('ArrowUp');
    await expect(rows.nth(1)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(rows.first()).toBeFocused();
    await rows.nth(1).click({ modifiers: ['Control'] });
    await expect(rows.nth(1)).toHaveAttribute('aria-selected', 'true');
    await rows.nth(1).click({ modifiers: ['Control'] });
    await expect(rows.nth(1)).toHaveAttribute('aria-selected', 'false');
    await expect(rows.first()).toHaveAttribute('aria-selected', 'true');
  });
}
