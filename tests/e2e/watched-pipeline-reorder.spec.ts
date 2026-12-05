import { expect, test } from '@playwright/test';

test('reorders watched pipelines from any sort, switching to Manual, and restores that order after reload', async ({ page }) => {
  async function openPipelines() {
    await page.getByRole('grid', { name: 'My review pull requests' }).waitFor();
    await page.keyboard.press('g');
    await page.keyboard.press('p');
  }

  await page.goto('/');
  await openPipelines();
  const sort = page.getByRole('combobox', { name: 'Sort pipelines' });
  const rows = page.locator('[data-board-header]');
  const ci = rows.filter({ hasText: 'CI' });
  const nightly = rows.filter({ hasText: 'Nightly' });
  await expect(sort).toHaveValue('status');
  // Reordering needs no mode switch: dragging in Status sort switches to Manual.
  await expect(ci).toHaveAttribute('draggable', 'true');
  await sort.selectOption('name');
  await expect(rows).toHaveText([/CI/, /Nightly/]);
  await nightly.dragTo(ci);
  await expect(sort).toHaveValue('manual');
  await expect(rows).toHaveText([/Nightly/, /CI/]);
  await expect(nightly).toHaveAttribute('aria-expanded', 'false');
  await sort.selectOption('name');
  await expect(rows).toHaveText([/CI/, /Nightly/]);
  await sort.selectOption('manual');
  await expect(rows).toHaveText([/Nightly/, /CI/]);

  await nightly.focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(nightly.getByText('Alt+↑/↓')).toBeVisible();
  await expect(rows).toHaveText([/CI/, /Nightly/]);
  await expect(nightly).toBeFocused();
  await page.keyboard.press('Alt+ArrowUp');
  await expect(rows).toHaveText([/Nightly/, /CI/]);
  await page.reload();
  await openPipelines();
  await expect(sort).toHaveValue('manual');
  await expect(rows).toHaveText([/Nightly/, /CI/]);
});
