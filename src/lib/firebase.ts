/**
 * ArenaHub — Firebase SDK initialization
 *
 * Reads config from Vite env vars (VITE_FIREBASE_*).
 * Copy .env.example → .env and fill in your Firebase project values.
 *
 * If the env vars are missing or empty, provides a valid fallback so
 * the UI loads cleanly without throwing synchronous initialization errors.
 */

import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getAuth, Auth, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, Firestore, connectFirestoreEmulator } from 'firebase/firestore';

const rawApiKey = (import.meta.env.VITE_FIREBASE_API_KEY || '').trim();
const rawProjectId = (import.meta.env.VITE_FIREBASE_PROJECT_ID || '').trim();

// Track whether Firebase is configured with real non-placeholder credentials
export const isFirebaseConfigured = Boolean(
  rawApiKey &&
  rawProjectId &&
  !rawApiKey.includes('Placeholder') &&
  !rawApiKey.includes('placeholder')
);

// Firebase SDK requires apiKey to be a non-empty string without colon (':')
const fallbackKey = 'AIzaSyPlaceholderKeyForArenaHubDemo';

const firebaseConfig = {
  apiKey: rawApiKey || fallbackKey,
  authDomain:
    (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim() ||
    `${rawProjectId || 'arenahub-demo'}.firebaseapp.com`,
  projectId: rawProjectId || 'arenahub-demo',
  storageBucket:
    (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '').trim() ||
    `${rawProjectId || 'arenahub-demo'}.appspot.com`,
  messagingSenderId:
    (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim() ||
    '123456789012',
  appId:
    (import.meta.env.VITE_FIREBASE_APP_ID || '').trim() ||
    '1:123456789012:web:arenahubdemounit',
};

/**
 * Firestore with an on-device cache, so a returning visitor sees the last brackets, schedule and standings at once
 * while the live listeners catch up. The cache is wiped on sign-out (clearDeviceData), and the emulator test site
 * keeps memory only. Browsers that refuse storage fall back to memory on their own.
 */
function openFirestore(firebaseApp: FirebaseApp): Firestore {
  const emulated = (import.meta.env.DEV || import.meta.env.MODE === 'test') && import.meta.env.VITE_FIREBASE_EMULATORS === 'true';
  if (emulated || typeof window === 'undefined' || !('indexedDB' in window)) return getFirestore(firebaseApp);
  try {
    return initializeFirestore(firebaseApp, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  } catch {
    return getFirestore(firebaseApp);
  }
}

let app: FirebaseApp;
let auth: Auth;
let db: Firestore;

try {
  app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = openFirestore(app);
} catch (err) {
  console.warn('[ArenaHub] Firebase initialization notice:', err);
  // Ensure app and auth exist
  app = getApps().length > 0 ? getApp() : initializeApp({
    apiKey: fallbackKey,
    projectId: 'arenahub-demo',
  });
  auth = getAuth(app);
  db = getFirestore(app);
}

// Emulators: the dev server, or a site built with --mode test (npm run demo, served from dist-demo/ only).
// The production build is mode "production" with the real project, so it can never reach this.
export const useFirebaseEmulators = (import.meta.env.DEV || import.meta.env.MODE === 'test')
  && import.meta.env.VITE_FIREBASE_EMULATORS === 'true' && rawProjectId === 'demo-arenahub';
// A phone on the same Wi-Fi opens the test site at the laptop's address, so it reaches the emulators there too.
export const emulatorHost = typeof window !== 'undefined' && /^(\d{1,3}\.){3}\d{1,3}$/.test(window.location.hostname)
  ? window.location.hostname : '127.0.0.1';
if (useFirebaseEmulators) {
  connectAuthEmulator(auth, `http://${emulatorHost}:9098`, { disableWarnings: true });
  connectFirestoreEmulator(db, emulatorHost, 8085);
}

export { app, auth, db };

/**
 * Sign-out on a shared computer must not leave tournament data or chat history behind: stop Firestore, wipe its
 * on-device cache, then reload so the next person starts from a clean, working client.
 */
export async function clearDeviceData(): Promise<void> {
  try {
    const { terminate, clearIndexedDbPersistence } = await import('firebase/firestore');
    await terminate(db);
    await clearIndexedDbPersistence(db);
  } catch { /* nothing cached, or another tab still holds it: the reload below still drops the session */ }
  window.location.reload();
}
