import { invoke } from '@tauri-apps/api/core';
import { GoogleAuthProvider, signInWithCredential, signInWithPopup, type Auth } from 'firebase/auth';
import { isDesktopApp } from './runtime';

interface DesktopGoogleTokens {
  idToken: string;
  accessToken: string;
  scope: string;
}

/** Preserve browser popups on the web; desktop authorization uses the OS browser. */
export async function authenticateGoogle(auth: Auth, provider: GoogleAuthProvider, calendar = false) {
  if (!isDesktopApp()) {
    const result = await signInWithPopup(auth, provider);
    return { user: result.user, accessToken: GoogleAuthProvider.credentialFromResult(result)?.accessToken };
  }
  let tokens: DesktopGoogleTokens;
  try {
    tokens = await invoke<DesktopGoogleTokens>('google_oauth', { calendar });
  } catch (error) {
    // Tauri command failures are strings; normalize them for the login UI.
    throw Object.assign(new Error(typeof error === 'string' ? error : 'Google sign-in could not complete.'), { cause: error });
  }
  const result = await signInWithCredential(auth, GoogleAuthProvider.credential(tokens.idToken, tokens.accessToken));
  return { user: result.user, accessToken: tokens.accessToken };
}
