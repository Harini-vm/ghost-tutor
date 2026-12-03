import { expect, test } from '@playwright/test';

test('shows the My Discs window after the boot screen is skipped', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /skip/i }).click();
  await expect(page.getByRole('region', { name: 'My Discs' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load demo disc' })).toBeVisible();
});

test('goes straight to the desktop on a repeat visit', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ghost-boot-seen', '1'));
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'My Discs' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: /starting/i })).toHaveCount(0);
});

test('opens About from the Start menu and lists it on the taskbar', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ghost-boot-seen', '1'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('menuitem', { name: 'About' }).click();
  await expect(page.getByRole('region', { name: 'About' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Taskbar' }).getByRole('button', { name: 'About' })).toBeVisible();
});
