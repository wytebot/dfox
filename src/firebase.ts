import { initializeApp, getApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithRedirect, getRedirectResult, signInWithCredential, onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';

const config = {
  apiKey: 'AIzaSyCKNO8zgg0SCjjlTwtWfIohx3Aa9Otc1EM',
  authDomain: 'dfox-61.firebaseapp.com',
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
    const result = await FirebaseAuthentication.signInWithGoogle({ useCredentialManager: true, skipNativeAuth: true });
    const idToken = result.credential?.idToken;
    if (!idToken) throw new Error('Google did not return an ID token. Check the Android OAuth client, SHA-1/SHA-256 fingerprints and google-services.json.');
    await signInWithCredential(auth, GoogleAuthProvider.credential(idToken, result.credential?.accessToken ?? undefined));
    return 'native';
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  await signInWithRedirect(auth, provider);
  return 'redirect';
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
