import { expect, test } from '@playwright/test';

/** Pretend this is a repeat visit, so the boot and welcome screens are skipped. */
const markSeen = () => {
  localStorage.setItem('ghost-boot-seen', '1');
  localStorage.setItem('ghost-welcome-seen', '1');
};

test('first visit: boot screen, then the welcome scene, then the desktop', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /skip/i }).click();
  await expect(page.getByRole('heading', { name: 'Ghost Tutor — the study disc, resurrected' })).toBeVisible();
  await page.getByRole('button', { name: 'Enter' }).click();
  await expect(page.getByRole('region', { name: 'My Discs' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load demo disc' })).toBeVisible();
});

test('the welcome scene can be skipped with any key', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ghost-boot-seen', '1'));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /study disc, resurrected/ })).toBeVisible();
  await page.keyboard.press('x');
  await expect(page.getByRole('region', { name: 'My Discs' })).toBeVisible();
});

test('goes straight to the desktop on a repeat visit', async ({ page }) => {
  await page.addInitScript(markSeen);
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'My Discs' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('opens About from the Start menu and lists it on the taskbar', async ({ page }) => {
  await page.addInitScript(markSeen);
  await page.goto('/');
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('menuitem', { name: 'About' }).click();
  await expect(page.getByRole('region', { name: 'About' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Taskbar' }).getByRole('button', { name: 'About' })).toBeVisible();
});
