// Arena AI chats belong to one account. Runs against the Firestore emulator only.
import { before, after, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, setDoc } from 'firebase/firestore';

let env;
const as = (uid, extra = {}) => env.authenticatedContext(uid, { email_verified: true, email: `${uid}@wmsu.edu.ph`, ...extra }).firestore();
const chat = (over = {}) => ({ title: 'Who plays next?', createdAt: 1, updatedAt: 2, messages: '[]', savedAt: serverTimestamp(), ...over });
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-arenahub-chats', firestore: { host: '127.0.0.1', port: 8085, rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8') } });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => { for (const uid of ['me', 'other', 'boss', 'banned']) await setDoc(doc(ctx.firestore(), 'users', uid), { uid, email: `${uid}@wmsu.edu.ph`, status: uid === 'banned' ? 'banned' : 'active', emailVerified: true }); });
});
after(() => env?.cleanup());

test('the owner can save, list, change and delete chats', async () => {
  const db = as('me'), ref = doc(db, 'users/me/aiChats/c1');
  await assertSucceeds(setDoc(ref, chat()));
  await assertSucceeds(setDoc(ref, chat({ title: 'Renamed' })));
  await assertSucceeds(getDocs(query(collection(db, 'users/me/aiChats'), orderBy('updatedAt', 'desc'), limit(50))));
  await assertSucceeds(getDocs(collection(db, 'users/me/aiChats')));
  await assertSucceeds(deleteDoc(ref));
  await assertSucceeds(setDoc(doc(db, 'users/me/aiChatSettings/main'), { retentionDays: 90, seenAt: serverTimestamp() }));
});
test('nobody else reads or changes them, including admins', async () => {
  await assertSucceeds(setDoc(doc(as('me'), 'users/me/aiChats/c2'), chat()));
  for (const db of [as('other'), as('boss', { admin: true, role: 'admin' }), env.unauthenticatedContext().firestore()]) {
    await assertFails(getDoc(doc(db, 'users/me/aiChats/c2')));
    await assertFails(getDocs(collection(db, 'users/me/aiChats')));
    await assertFails(setDoc(doc(db, 'users/me/aiChats/c2'), chat()));
    await assertFails(deleteDoc(doc(db, 'users/me/aiChats/c2')));
    await assertFails(getDoc(doc(db, 'users/me/aiChatSettings/main')));
  }
});
test('banned accounts cannot save chats', async () => { await assertFails(setDoc(doc(as('banned'), 'users/banned/aiChats/c1'), chat())); });
test('malformed or oversized chats are refused', async () => {
  const db = as('me');
  for (const bad of [{ extra: 1 }, { title: '' }, { title: 'x'.repeat(101) }, { messages: ['a'] }, { messages: 'x'.repeat(700_001) }, { updatedAt: 'now' }, { savedAt: new Date(0) }]) await assertFails(setDoc(doc(db, 'users/me/aiChats/bad'), chat(bad)));
  await assertFails(setDoc(doc(db, 'users/me/aiChatSettings/main'), { retentionDays: 1, seenAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db, 'users/me/aiChatSettings/else'), { retentionDays: 30, seenAt: serverTimestamp() }));
});
