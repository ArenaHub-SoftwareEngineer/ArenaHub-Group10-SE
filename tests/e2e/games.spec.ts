import { expect, test } from '@playwright/test';
import { ORGANIZER, signIn, watchErrors } from './helpers';

const SHOTS = process.env.GAMES_SHOTS_DIR;
const RUN = Date.now().toString(36).slice(-4).toUpperCase();
const TEKKEN = `Tekken 8 ${RUN}`;
const UPLOAD = `Valorant Mobile Cup Edition ${RUN}`;

test('staff add a game with a preset cover, then with an uploaded picture, then remove it', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, ORGANIZER);
  await page.evaluate(() => { location.hash = '#/admin/games'; });
  await expect(page.getByRole('list', { name: 'Games' })).toBeVisible({ timeout: 30_000 });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/games-page.png`, fullPage: true });

  // Simplest path: open, type a name, press Add game. The pre-selected cover must be accepted.
  await page.locator('.adp-head').getByRole('button', { name: 'Add game' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Game name/).fill(TEKKEN);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/games-dialog.png` });
  await dialog.getByRole('button', { name: 'Add game' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(`Added ${TEKKEN}.`)).toBeVisible();
  await expect(page.getByRole('list', { name: 'Games' }).getByText(TEKKEN, { exact: true })).toBeVisible();

  // Uploaded picture: a large image is shrunk so the shared catalog stays small.
  await page.locator('.gm-add').click();
  await dialog.getByLabel(/Game name/).fill(UPLOAD);
  const big = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 3000; canvas.height = 2000;
    const c = canvas.getContext('2d')!;
    for (let i = 0; i < 4000; i++) { c.fillStyle = `hsl(${i % 360} 80% 50%)`; c.fillRect(Math.random() * 3000, Math.random() * 2000, 60, 60); }
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await dialog.locator('input[type=file]').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from(big, 'base64') });
  await expect(dialog.locator('.gm-preview img')).toHaveAttribute('src', /^data:image\/(webp|jpeg)/);
  await dialog.getByRole('button', { name: 'Add game' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(`Added ${UPLOAD}.`)).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/games-added.png`, fullPage: true });

  // Remove one.
  await page.getByRole('button', { name: `Remove ${TEKKEN}` }).click({ force: true });
  await page.getByRole('button', { name: 'Remove game' }).click();
  await expect(page.getByText(`Removed ${TEKKEN}.`)).toBeVisible();
  await expect(page.getByRole('list', { name: 'Games' }).getByText(TEKKEN, { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: `Remove ${UPLOAD}` }).click({ force: true });
  await page.getByRole('button', { name: 'Remove game' }).click();
  await expect(page.getByText(`Removed ${UPLOAD}.`)).toBeVisible();

  // Phone width: nothing overlaps or spills sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.gm-add').click();
  await expect(dialog).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/games-dialog-phone.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  expect(errors).toEqual([]);
});
