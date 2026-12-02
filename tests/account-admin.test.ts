import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { AuthError, type Caller } from '../server/auth.ts';
import { createAccountAdminRouter, type AccountRemover } from '../server/accountAdmin.ts';

const callers: Record<string, Caller> = {
  admin: { uid: 'admin-uid-1', email: 'a@wmsu.edu.ph', campus: true, admitted: true, staff: true, role: 'admin' },
  organizer: { uid: 'org-uid-1', email: 'o@wmsu.edu.ph', campus: true, admitted: true, staff: true, role: 'organizer' },
};

async function serve(claims: Record<string, Record<string, unknown> | null>) {
  const removed: string[] = [];
  const remover: AccountRemover = {
    async claims(uid) { return uid in claims ? claims[uid] : {}; },
    async remove(uid) { removed.push(uid); return { name: 'Test', email: 't@example.com' }; },
  };
  const verify = async (token?: string) => { const caller = token && callers[token]; if (!caller) throw new AuthError(401, 'Sign in to continue.'); return caller; };
  const app = express().use('/api/admin', createAccountAdminRouter({}, { verify, remover }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin/users/`;
  const call = (uid: string, token?: string) => fetch(base + uid, { method: 'DELETE', headers: token ? { Authorization: `Bearer ${token}` } : {} });
  return { call, removed, close: () => server.close() };
}

test('only an admin removes accounts, never their own or a staff account', async () => {
  const { call, removed, close } = await serve({ 'staff-uid-9': { role: 'moderator' }, 'boss-uid-9': { admin: true } });
  try {
    assert.equal((await call('student-uid-1')).status, 401);
    assert.equal((await call('student-uid-1', 'organizer')).status, 403);
    assert.equal((await call('admin-uid-1', 'admin')).status, 400);
    assert.equal((await call('staff-uid-9', 'admin')).status, 400);
    assert.equal((await call('boss-uid-9', 'admin')).status, 400);
    assert.equal((await call('bad%20id', 'admin')).status, 400);
    assert.deepEqual(removed, []);
    const ok = await call('student-uid-1', 'admin');
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).removed, true);
    assert.deepEqual(removed, ['student-uid-1']);
  } finally { close(); }
});

test('without a service account the server says so instead of half-removing', async () => {
  const verify = async () => callers.admin;
  const app = express().use('/api/admin', createAccountAdminRouter({}, { verify, remover: null }));
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin/users/student-uid-1`, { method: 'DELETE', headers: { Authorization: 'Bearer x' } });
    assert.equal(res.status, 503);
    assert.match((await res.json()).error, /service account/);
  } finally { server.close(); }
});
