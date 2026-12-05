import { initializeApp, getApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithCredential, onAuthStateChanged, signOut, type User } from 'firebase/auth';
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

export async function googleSignIn(){
  if (Capacitor.isNativePlatform()) {
    const result = await FirebaseAuthentication.signInWithGoogle();
    const token = result.credential?.idToken;
    if (!token) throw new Error('Google did not return an ID token. Check the Android OAuth client and SHA fingerprints.');
    const credential = GoogleAuthProvider.credential(token);
    return signInWithCredential(auth, credential);
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({prompt:'select_account'});
  return signInWithPopup(auth, provider);
}
export async function googleSignOut(){
  if (Capacitor.isNativePlatform()) await FirebaseAuthentication.signOut();
  await signOut(auth);
}
