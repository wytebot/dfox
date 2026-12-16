import { initializeApp, getApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithRedirect, getRedirectResult, signInWithCredential, onAuthStateChanged, signOut, deleteUser, reauthenticateWithCredential, reauthenticateWithPopup, type User } from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';

/**
 * Browser redirect sign-in must run on the same site as the app. Browsers block the cross-site storage Firebase otherwise
 * uses to return the result, so the browser uses this site's host and vercel.json proxies /__/auth/* to Firebase.
 * Localhost and the native app keep the Firebase domain.
 */
function authDomainFor(): string {
  if (typeof window === 'undefined' || Capacitor.isNativePlatform()) return 'dfox-61.firebaseapp.com';
  const host = window.location.hostname;
  return /^(localhost|127\.0\.0\.1)$/.test(host) ? 'dfox-61.firebaseapp.com' : host;
}

const config = {
  apiKey: 'AIzaSyCKNO8zgg0SCjjlTwtWfIohx3Aa9Otc1EM',
  authDomain: authDomainFor(),
  projectId: 'dfox-61',
  storageBucket: 'dfox-61.firebasestorage.app',
  messagingSenderId: '918644565270',
  appId: '1:918644565270:web:58f1f03d5c849333471c37',
  measurementId: 'G-05PDBM77RF'
};
const app = getApps().length ? getApp() : initializeApp(config);
export const auth = getAuth(app);
export type DfoxUser = User;
export const watchUser = (cb:(u:User|null)=>void)=>onAuthStateChanged(auth,cb);

/** True when the person dismissed the Google account picker (not an error worth showing). */
export function isSignInCancelled(e: unknown){
  const code = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code?: unknown }).code) : '';
  const msg = typeof e === 'object' && e !== null && 'message' in e ? String((e as { message?: unknown }).message) : '';
  return /cancel|dismiss|closed-by-user|popup-closed/i.test(`${code} ${msg}`);
}

/**
 * Android app: the native Google account picker (Credential Manager) opens as a system sheet, and the returned
 * Google ID token is exchanged for a Firebase session in the WebView. No browser or popup is ever opened.
 * Browser / PWA: full-page redirect to Google (popups are unreliable on mobile browsers); the result is picked up by
 * completeRedirectSignIn() when the page loads again.
 * Returns 'native' when signed in immediately, 'redirect' when the page is about to navigate away.
 */
export async function googleSignIn(): Promise<'native' | 'redirect'> {
  if (Capacitor.isNativePlatform()) {
    await signInWithCredential(auth, await nativeGoogleCredential());
    return 'native';
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  await signInWithRedirect(auth, provider);
  return 'redirect';
}

/** Native Google picker. Setup mistakes (missing google.json, unregistered SHA-1, no web client) get one readable message. */
async function nativeGoogleCredential() {
  try {
    const result = await FirebaseAuthentication.signInWithGoogle({ useCredentialManager: true, skipNativeAuth: true });
    const idToken = result.credential?.idToken;
    if (!idToken) throw new Error('NO_ID_TOKEN');
    return GoogleAuthProvider.credential(idToken, result.credential?.accessToken ?? undefined);
  } catch (e) {
    if (isSignInCancelled(e)) throw e;
    const msg = typeof e === 'object' && e !== null && 'message' in e ? String((e as { message?: unknown }).message) : String(e);
    if (/NO_ID_TOKEN|developer_error|\b10:|default_web_client_id|google-services|google\.json|no credential|12500|configuration/i.test(msg)) {
      throw new Error('Google sign-in is not set up in this build. Put the Firebase Android config (google.json) in the project root, register this build\'s SHA-1/SHA-256 fingerprints for com.dfox.studio in Firebase, then rebuild the app.');
    }
    throw e;
  }
}

/** Call once on page load in the browser: completes a pending Google redirect. Resolves null when there is none. */
export async function completeRedirectSignIn(): Promise<User | null> {
  if (Capacitor.isNativePlatform()) return null;
  const result = await getRedirectResult(auth);
  return result?.user ?? null;
}
export async function googleSignOut(){
  if (Capacitor.isNativePlatform()) await FirebaseAuthentication.signOut();
  await signOut(auth);
}

/**
 * Permanently deletes the signed-in account (Google Play account-deletion requirement).
 * 1. Asks the billing server to erase the entitlement record (POST /api/account/delete, see BILLING-SERVER.md).
 *    A server that has not deployed the endpoint (404/405) is tolerated; any other failure stops here so nothing is orphaned.
 * 2. Deletes the Firebase user. Firebase wants a recent sign-in, so the Google sign-in is repeated once if needed.
 */
export async function deleteCurrentAccount(): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('You are not signed in.');
  let res: Response;
  try {
    res = await fetch('/api/account/delete', { method: 'POST', headers: { Authorization: `Bearer ${await user.getIdToken(true)}` }, cache: 'no-store' });
  } catch {
    throw new Error('Could not reach the server to erase your records. Check your connection and try again.');
  }
  if (!res.ok && res.status !== 404 && res.status !== 405) throw new Error('The server could not erase your records right now. Please try again in a few minutes, or email support.');
  try {
    await deleteUser(user);
  } catch (e) {
    const code = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code?: unknown }).code) : '';
    if (code !== 'auth/requires-recent-login') throw e;
    if (Capacitor.isNativePlatform()) {
      await reauthenticateWithCredential(user, await nativeGoogleCredential());
    } else {
      await reauthenticateWithPopup(user, new GoogleAuthProvider());
    }
    await deleteUser(user);
  }
  if (Capacitor.isNativePlatform()) { try { await FirebaseAuthentication.signOut(); } catch { /* already signed out */ } }
}
