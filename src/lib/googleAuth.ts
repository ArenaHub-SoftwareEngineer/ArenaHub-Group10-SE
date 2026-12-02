import { GoogleAuthProvider, getIdTokenResult, type User } from 'firebase/auth';
import { acceptsGoogleAccount, GOOGLE_DOMAIN_ERROR } from './institution';

export function institutionalGoogleProvider() {
  const provider = new GoogleAuthProvider();
  // No hd hint: invited guests sign in with personal Google accounts too. Students pick their campus account.
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

export async function enforceGoogleInstitution(user: User) {
  const token = await getIdTokenResult(user);
  if (token.signInProvider === 'google.com' && !acceptsGoogleAccount(user)) {
    throw new Error(GOOGLE_DOMAIN_ERROR);
  }
}
