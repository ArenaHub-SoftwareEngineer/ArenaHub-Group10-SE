// Arena AI chats follow the account: two browsers signed in as the same student, on the emulators.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { STUDENT, signIn } from './helpers';

async function device(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await signIn(page, STUDENT);
  await page.evaluate(() => { window.location.hash = '#/arena/ai-assistant'; });
  await expect(page.getByLabel('Message Arena AI')).toBeVisible({ timeout: 20_000 });
  const toggle = page.locator('.chat-history-toggle');
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  await expect(page.locator('.chat-history-policy')).toContainText('Synced to your account', { timeout: 20_000 });
  return { context, page };
}
const row = (page: Page, title: string) => page.locator('.chat-history-row').filter({ hasText: title });
async function ask(page: Page, text: string) {
  const answers = page.locator('.chat-response-actions'), before = await answers.count();
  await page.getByLabel('Message Arena AI').fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(answers).toHaveCount(before + 1, { timeout: 30_000 });
}
async function remove(page: Page, title: string) {
  await page.getByRole('button', { name: `Delete ${title}` }).click();
  await page.getByRole('button', { name: 'Delete conversation', exact: true }).click();
}

test('chats appear on, change on and are deleted from every device', async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-1440', 'Two signed-in browsers; one width is enough.');
  test.setTimeout(240_000);
  const run = Date.now() % 100000, title = `Who plays next? run ${run}`, offlineTitle = `Show the standings run ${run}`;
  const a = await device(browser), b = await device(browser);

  // A new chat on one device appears on the other with its answer.
  await ask(a.page, title);
  await expect(row(b.page, title)).toBeVisible({ timeout: 20_000 });
  await row(b.page, title).locator('.chat-history-select').click();
  await expect(b.page.locator('.chat-assistant-text').last()).toContainText(/Next|match/i);

  // A follow-up on the second device reaches the first, which has the same chat open.
  await ask(b.page, `Show the standings, follow-up ${run}`);
  await expect(a.page.locator('.chat-user-text', { hasText: `follow-up ${run}` })).toBeVisible({ timeout: 20_000 });

  // A browser that lost its storage gets the chat back instead of deleting it.
  await b.page.evaluate(() => localStorage.setItem('probe', '1'));
  await b.context.close();
  const c = await device(browser);
  await expect(row(c.page, title)).toBeVisible({ timeout: 20_000 });

  // Offline changes lose to a delete made elsewhere, and never bring the chat back.
  await c.context.setOffline(true);
  await row(c.page, title).locator('.chat-history-select').click();
  await c.page.getByRole('button', { name: 'Rename conversation' }).click();
  await c.page.getByRole('textbox', { name: /Conversation name/ }).fill(`Offline ${run}`);
  await c.page.getByRole('button', { name: 'Save name' }).click();
  await remove(a.page, title);
  await expect(row(a.page, title)).toHaveCount(0);
  await a.page.waitForTimeout(2500);
  await c.context.setOffline(false);
  await expect(row(c.page, `Offline ${run}`)).toHaveCount(0, { timeout: 45_000 });
  await a.page.reload();
  await expect(a.page.locator('.chat-history-policy')).toContainText('Synced to your account', { timeout: 30_000 });
  await expect(row(a.page, title)).toHaveCount(0);
  await expect(row(a.page, `Offline ${run}`)).toHaveCount(0);

  // Delete all empties the account.
  await a.page.getByRole('button', { name: 'New chat' }).first().click();
  await ask(a.page, offlineTitle);
  await expect(row(c.page, offlineTitle)).toBeVisible({ timeout: 20_000 });
  await a.page.locator('.chat-history-policy').click();
  await a.page.getByRole('button', { name: 'Delete all chats' }).last().click();
  await a.page.getByRole('button', { name: 'Delete all chats' }).last().click();
  await expect(a.page.locator('.chat-history-row')).toHaveCount(0);
  await expect(c.page.locator('.chat-history-row')).toHaveCount(0, { timeout: 20_000 });
  await a.context.close(); await c.context.close();
});
