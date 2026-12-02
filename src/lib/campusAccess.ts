import { doc, getDocFromServer, runTransaction, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from './firebase';
import { serverClockOffset } from './serverClock';

import { CAMPUS_SHORT_NAME, hasCampusEmail } from './institution';
export { CAMPUS_DOMAIN, CAMPUS_NAME, hasCampusEmail } from './institution';
export const INVITE_DURATION = 20 * 60 * 1000;
const STORAGE_KEY = 'arenahub_spectator_invite';
// New invitations use a 10-character code people can read out or type (no I, L, O; about 50 bits,
// and each code lasts 20 minutes). Older 48-character hex tokens stay valid until they expire.
const tokenPattern = /^(?:[a-f0-9]{48}|[2-9A-HJKMNP-Z]{10})$/;
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
function newInviteCode() {
  let code = '';
  while (code.length < 10) {
    for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
      // 248 = 8 x 31, so every letter is equally likely.
      if (byte < 248 && code.length < 10) code += CODE_ALPHABET[byte % 31];
    }
  }
  return code;
}
/** "ABCDE-FGHJK" for display; the dash is optional when typing. */
export function formatInviteCode(token: string) {
  return token.length === 10 ? `${token.slice(0, 5)}-${token.slice(5)}` : token;
}

// The invite is kept in localStorage (not sessionStorage), so it survives the email-verification link, which opens
// ArenaHub in a new tab. It is dropped after 24 hours; the server still decides whether it is valid.
const KEEP_FOR = 24 * 60 * 60 * 1000;
function storeInvite(token: string) {
  const value = JSON.stringify({ token, savedAt: Date.now() });
  try { localStorage.setItem(STORAGE_KEY, value); return; } catch { /* Fall back to this tab only. */ }
  sessionStorage.setItem(STORAGE_KEY, value);
}
function readInvite(): string | null {
  for (const store of [() => localStorage, () => sessionStorage]) {
    try {
      const raw = store().getItem(STORAGE_KEY);
      if (!raw) continue;
      // Older builds stored the bare token in sessionStorage.
      const saved = raw.startsWith('{') ? JSON.parse(raw) as { token?: string; savedAt?: number } : { token: raw, savedAt: Date.now() };
      if (saved.token && tokenPattern.test(saved.token) && Date.now() - (saved.savedAt || 0) < KEEP_FOR) return saved.token;
      store().removeItem(STORAGE_KEY);
    } catch { /* Storage blocked or unreadable. */ }
  }
  return null;
}

export function captureSpectatorInvite() {
  const url = new URL(window.location.href);
  const invite = url.searchParams.get('spectatorInvite');
  if (invite === null) return;
  try {
    if (tokenPattern.test(invite)) storeInvite(invite);
    else clearSpectatorInvite();
  } catch { /* This browser blocks site storage, so the invite cannot be kept. */ }
  url.searchParams.delete('spectatorInvite');
  window.history.replaceState(window.history.state, '', url);
}

export function pendingSpectatorInvite(): string | null {
  return readInvite();
}

export async function checkSpectatorInvite(invite: string) {
  if (!tokenPattern.test(invite)) throw new Error('This invitation code is invalid. Scan a current student QR or enter its code.');
  try {
    const snapshot = await getDocFromServer(doc(db, 'campusInvites', invite));
    if (snapshot.exists()) return { expiresAt: snapshot.data().createdAt.toMillis() + INVITE_DURATION - await serverClockOffset(), issuer: String(snapshot.data().issuer || '') };
  } catch (error) {
    if ((error as { code?: string }).code !== 'permission-denied') throw error;
  }
  throw new Error('This invite has expired or is invalid. Ask the student for their current QR or code.');
}
export function rememberSpectatorInvite(token: string) {
  if (!tokenPattern.test(token)) throw new Error('Invalid invitation code.');
  try { storeInvite(token); }
  catch { throw new Error('Your browser could not save the invitation. Allow site storage or open ArenaHub in your regular browser.'); }
}
export function clearSpectatorInvite() {
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* Nothing to clear. */ }
  try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* Nothing to clear. */ }
}

/**
 * A personal-email guest signs up while their invite is still valid, then verifies their email, often in a new tab
 * and after the 20-minute code has expired. The claim records "this account signed up with a valid invite", so
 * admission can finish after verification (firestore.rules accept a claim up to 7 days old).
 */
export async function claimSpectatorInvite(user: User, invite = pendingSpectatorInvite()): Promise<boolean> {
  if (!invite || !user.email || hasCampusEmail(user.email)) return false;
  try {
    const { issuer } = await checkSpectatorInvite(invite);
    await setDoc(doc(db, 'spectatorClaims', user.uid), { email: user.email.toLowerCase(), invite, issuer, claimedAt: serverTimestamp() });
    return true;
  } catch { return false; }
}

export async function redeemSpectatorAccess(user: User): Promise<void> {
  const token = await user.getIdTokenResult(true);
  if (token.signInProvider !== 'google.com' && token.signInProvider !== 'password') {
    throw new Error('Sign in with Google or a verified email to continue.');
  }
  const ref = doc(db, 'spectatorAdmissions', user.uid);
  const existing = await getDocFromServer(ref);
  if (existing.data()?.email === user.email) return;
  const admit = async (invite: string, issuer: string) => {
    try {
      // issuer = the student who vouched for this guest (shown to admins as "Invited by").
      await setDoc(ref, { email: user.email, invite, issuer, admittedAt: serverTimestamp() });
      return true;
    } catch (error) {
      if ((error as { code?: string }).code !== 'permission-denied') throw error;
      // Another tab may have redeemed the same account first.
      return (await getDocFromServer(ref)).data()?.email === user.email;
    }
  };
  // 1. The invite this account claimed when it signed up (survives new tabs and the 20-minute expiry).
  const claimed = (await getDocFromServer(doc(db, 'spectatorClaims', user.uid)).catch(() => null))?.data();
  if (claimed && claimed.email === user.email?.toLowerCase() && typeof claimed.invite === 'string' && await admit(claimed.invite, String(claimed.issuer || ''))) {
    clearSpectatorInvite();
    return;
  }
  // 2. A current invite scanned or typed in this browser.
  const invite = pendingSpectatorInvite();
  if (!invite) throw new Error(`Scan a current ${CAMPUS_SHORT_NAME} student QR to access ArenaHub as a spectator.`);
  const { issuer } = await checkSpectatorInvite(invite);
  if (!await admit(invite, issuer)) throw new Error(`Spectator access could not be verified. Scan a current ${CAMPUS_SHORT_NAME} student QR and try again.`);
  clearSpectatorInvite();
}

export async function currentStudentInvite(user: User) {
  const ref = doc(db, 'studentInviteSlots', user.uid);
  // Expiry is judged on the server's clock, the same clock the rules use.
  const offset = await serverClockOffset();
  await runTransaction(db, async transaction => {
    const old = (await transaction.get(ref)).data();
    if (old?.createdAt instanceof Timestamp && Date.now() + offset < old.createdAt.toMillis() + INVITE_DURATION) return;
    const token = newInviteCode();
    const createdAt = serverTimestamp();
    transaction.set(ref, { token, createdAt });
    transaction.set(doc(db, 'campusInvites', token), { issuer: user.uid, createdAt });
    if (old?.token && tokenPattern.test(old.token)) transaction.delete(doc(db, 'campusInvites', old.token));
  });
  const invite = (await getDocFromServer(ref)).data();
  if (!invite || !(invite.createdAt instanceof Timestamp)) throw new Error('The QR is not available yet.');
  const url = new URL(window.location.pathname, window.location.origin);
  url.searchParams.set('spectatorInvite', invite.token);
  // expiresAt is on this device's clock, so countdowns can compare it with Date.now(); never more than 20 minutes away.
  const expiresAt = Math.min(Date.now() + INVITE_DURATION, invite.createdAt.toMillis() + INVITE_DURATION - offset);
  return { url: url.href, code: invite.token as string, expiresAt };
}
