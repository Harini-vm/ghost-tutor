import { expect, test } from '@playwright/test';

/** Pretend this is a repeat visit, and force whisper mode so no model is ever loaded. */
const setup = () => {
  localStorage.setItem('ghost-boot-seen', '1');
  localStorage.setItem('ghost-welcome-seen', '1');
  localStorage.setItem('ghost-whisper-mode', '1');
};

const QUIZ_SIZE = 5;

test('demo disc: Pop Quiz in whisper mode, 5 keyboard answers, then the score heading', async ({ page }) => {
  await page.addInitScript(setup);
  await page.goto('/');

  await page.getByRole('button', { name: 'Load demo disc' }).click();
  const seance = page.getByRole('region', { name: /^Séance:/ });
  await expect(seance).toBeVisible({ timeout: 30_000 });

  const popQuiz = seance.getByRole('button', { name: 'Pop Quiz' });
  await expect(popQuiz).toBeEnabled();
  await popQuiz.focus();
  await page.keyboard.press('Enter');

  for (let n = 1; n <= QUIZ_SIZE; n++) {
    await expect(page.getByText(`Question ${n} of ${QUIZ_SIZE}`)).toBeVisible();
    await expect(page.getByText('Whisper mode', { exact: true })).toBeVisible();
    await expect(page.getByRole('radio')).toHaveCount(4);
    await page.keyboard.press('1');
    await expect(page.getByText(/^(Correct|Wrong)/)).toBeVisible();

    const advance = page.getByRole('button', { name: n === QUIZ_SIZE ? 'See score' : 'Next' });
    await advance.focus();
    await page.keyboard.press('Enter');
  }

  await expect(page.getByRole('heading', { name: /^\d\/5 — the spirits are (delighted|pleased|patient|restless)$/ })).toBeFocused();
});
