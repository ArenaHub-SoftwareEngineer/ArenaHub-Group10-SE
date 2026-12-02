import { expect, test } from '@playwright/test';
import { QA_PASSWORD, STUDENT, signIn, watchErrors } from './helpers';

// The whole guest path from a student's QR link: sign up with a personal email, verify it from the inbox,
// then sign in on a different device. The invite is claimed at sign-up, so the second device needs no QR.
const OOB = 'http://127.0.0.1:9098/emulator/v1/projects/demo-arenahub/oobCodes';
type Oob = { email: string; requestType: string; oobLink: string };

test('a guest invited by QR link signs up, verifies on another device and gets in without the QR again', async ({ page, browser }) => {
  // 1. The student opens Settings > Invite and reads out the code.
  await signIn(page, STUDENT);
  await page.goto('/#/arena/settings');
  await page.getByRole('tab', { name: 'Invite' }).click();
  await expect(page.getByRole('timer')).toBeVisible({ timeout: 20_000 });
  const label = await page.getByRole('button', { name: /^Invite code/ }).getAttribute('aria-label');
  const code = (label || '').replace(/^Invite code /, '').replace(/\. Copy code$/, '').replace(/ /g, '');
  expect(code).toMatch(/^[2-9A-HJKMNP-Z]{10}$/);

  // 2. The guest opens the invite link on their phone and signs up with a personal email.
  const phone = await browser.newContext();
  const guest = await phone.newPage();
  const errors = watchErrors(guest);
  const email = `guest-${Date.now()}@example.com`;
  await guest.goto(`/?spectatorInvite=${code}`);
  await expect(guest.getByText('Invitation ready')).toBeVisible({ timeout: 20_000 });
  await guest.getByRole('button', { name: 'Sign up', exact: true }).last().click();
  await guest.getByLabel('First name').fill('Guest');
  await guest.getByLabel('Last name').fill('Viewer');
  await guest.getByLabel('Email address').fill(email);
  await guest.getByRole('textbox', { name: 'Password', exact: true }).fill(QA_PASSWORD);
  await guest.getByLabel('Confirm password').fill(QA_PASSWORD);
  await guest.locator('button.auth-submit').click();
  await expect(guest.getByRole('heading', { name: 'Verify your email' })).toBeVisible({ timeout: 20_000 });
  await phone.close();

  // 3. They open the email link later, on another device with no saved invite.
  let link = '';
  await expect.poll(async () => {
    const { oobCodes } = await (await fetch(OOB)).json() as { oobCodes: Oob[] };
    link = oobCodes.filter(c => c.email === email && c.requestType === 'VERIFY_EMAIL').at(-1)?.oobLink || '';
    return link;
  }, { timeout: 15_000 }).not.toBe('');
  const laptop = await browser.newContext();
  const inbox = await laptop.newPage();
  await inbox.goto(link);
  const other = await laptop.newPage();
  await other.goto('/');
  await other.getByRole('button', { name: /sign in to arenahub/i }).first().click();
  await other.getByRole('textbox', { name: 'Email address' }).fill(email);
  await other.getByRole('textbox', { name: 'Password', exact: true }).fill(QA_PASSWORD);
  await other.locator('button.auth-submit').click();

  // In, as a guest: no admission screen, and Arena AI / Fair play are not offered.
  await expect(other.getByRole('heading', { name: 'Finish spectator admission' })).toHaveCount(0);
  await other.goto('/#/arena/settings');
  await expect(other.getByRole('heading', { name: /Your/ })).toBeVisible({ timeout: 20_000 });
  await expect(other.getByRole('tab', { name: 'Invite' })).toHaveCount(0);
  await expect(other.locator('.stg-hero .stg-pill').first()).toHaveText('Guest');
  await laptop.close();
  expect(errors.filter(e => !e.includes('status of 409 (Conflict)'))).toEqual([]);
});
