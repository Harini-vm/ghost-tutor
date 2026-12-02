import { expect, test } from '@playwright/test';

test('shows the empty My Discs window', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'My Discs' })).toBeVisible();
});
