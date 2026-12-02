// Remove an account from ArenaHub (admin Users page). The browser cannot do this itself: the rules forbid
// deleting users/{uid}, and only firebase-admin can delete the sign-in account.
//
// Removing deletes the sign-in account, the profile (with its Arena AI chats and drafts), a guest's admission and
// a student's invite QR. Chat messages and team rosters they already posted stay, as they are part of match records.
// A removed person can sign up again; Ban is how to keep someone out.
import express from 'express';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { AuthError, STAFF_ROLES, bearer, callerVerifier, type VerifyCaller } from './auth.ts';
import { adminApp } from './firebaseAdmin.ts';

type Env = Record<string, string | undefined>;
const UID = /^[A-Za-z0-9_-]{6,128}$/;
class RemoveError extends Error { constructor(readonly status: number, message: string) { super(message); } }

/** The data-store side, swappable in tests. */
export interface AccountRemover {
  /** Null when no sign-in account exists (the profile may still be left over). */
  claims(uid: string): Promise<Record<string, unknown> | null>;
  remove(uid: string, actorId: string): Promise<{ name: string; email: string }>;
}

export function firebaseAccountRemover(env: Env): AccountRemover | null {
  const app = adminApp(env);
  if (!app) return null;
  const auth = getAuth(app), db = getFirestore(app);
  return {
    async claims(uid) {
      try { return (await auth.getUser(uid)).customClaims || {}; }
      catch (error) { if ((error as { code?: string }).code === 'auth/user-not-found') return null; throw error; }
    },
    async remove(uid, actorId) {
      const profile = db.doc(`users/${uid}`);
      const data = (await profile.get()).data() || {};
      const slot = (await db.doc(`studentInviteSlots/${uid}`).get()).data();
      // Sign-in first: once it is gone they cannot write anything back while the rest is deleted.
      try { await auth.deleteUser(uid); }
      catch (error) { if ((error as { code?: string }).code !== 'auth/user-not-found') throw error; }
      const batch = db.batch();
      batch.delete(db.doc(`spectatorAdmissions/${uid}`));
      batch.delete(db.doc(`studentInviteSlots/${uid}`));
      if (typeof slot?.token === 'string') batch.delete(db.doc(`campusInvites/${slot.token}`));
      batch.create(db.collection('auditEvents').doc(), {
        actorId, action: `Removed account ${String(data.name || uid).slice(0, 80)} (${String(data.email || 'no email').slice(0, 120)})`, createdAt: FieldValue.serverTimestamp(),
      });
      await batch.commit();
      await db.recursiveDelete(profile);
      return { name: String(data.name || ''), email: String(data.email || '') };
    },
  };
}

export function createAccountAdminRouter(env: Env, deps: { verify?: VerifyCaller; remover?: AccountRemover | null } = {}) {
  const verify = deps.verify || callerVerifier(env);
  const remover = deps.remover === undefined ? firebaseAccountRemover(env) : deps.remover;
  const router = express.Router();

  router.delete('/users/:uid', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const caller = await verify(bearer(req.get('authorization')));
      if (!caller.staff || caller.role !== 'admin') throw new RemoveError(403, 'Only a project administrator can remove accounts.');
      const uid = req.params.uid;
      if (!UID.test(uid)) throw new RemoveError(400, 'That account id is not valid.');
      if (uid === caller.uid) throw new RemoveError(400, 'You cannot remove your own account.');
      if (!remover) throw new RemoveError(503, 'Removing accounts needs the server service account. Ban them for now.');
      const claims = await remover.claims(uid);
      if (claims && (claims.admin === true || STAFF_ROLES.includes(String(claims.role || '')))) {
        throw new RemoveError(400, 'This is a staff account. Take away their staff role first.');
      }
      res.json({ removed: true, ...(await remover.remove(uid, caller.uid)) });
    } catch (error) {
      const status = error instanceof RemoveError || error instanceof AuthError ? error.status : 503;
      res.status(status).json({ error: status === 503 && !(error instanceof RemoveError) ? 'The account could not be removed. Try again in a moment.' : (error as Error).message });
    }
  });
  return router;
}
