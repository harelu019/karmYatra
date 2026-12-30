import { getAuth, GoogleAuthProvider } from "firebase/auth";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from "firebase/firestore";
import { getApps, initializeApp } from "firebase/app";
import { installFirebaseNetworkResilience } from "./firebaseNetwork";

const REQUIRED_ENV = {
  apiKey: import.meta.env ? import.meta.env.VITE_FIREBASE_API_KEY : undefined,
  authDomain: import.meta.env ? import.meta.env.VITE_FIREBASE_AUTH_DOMAIN : undefined,
  projectId: import.meta.env ? import.meta.env.VITE_FIREBASE_PROJECT_ID : undefined,
  storageBucket: import.meta.env ? import.meta.env.VITE_FIREBASE_STORAGE_BUCKET : undefined,
  messagingSenderId: import.meta.env ? import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID : undefined,
  appId: import.meta.env ? import.meta.env.VITE_FIREBASE_APP_ID : undefined,
} as const;

export const missingFirebaseEnvVars = Object.entries({
  VITE_FIREBASE_API_KEY: REQUIRED_ENV.apiKey,
  VITE_FIREBASE_AUTH_DOMAIN: REQUIRED_ENV.authDomain,
  VITE_FIREBASE_PROJECT_ID: REQUIRED_ENV.projectId,
  VITE_FIREBASE_APP_ID: REQUIRED_ENV.appId,
})
  .filter(([, value]) => !value || !String(value).trim())
  .map(([key]) => key);

export const isFirebaseConfigured = missingFirebaseEnvVars.length === 0;

// Never fall back to production credentials when environment variables are absent.
// An explicit unconfigured placeholder keeps the on-device IndexedDB workspace usable
// while blocking accidental cloud traffic until VITE_FIREBASE_* variables are provided.
const firebaseConfig = {
  apiKey: REQUIRED_ENV.apiKey || "unconfigured",
  authDomain: REQUIRED_ENV.authDomain || "unconfigured.invalid",
  projectId: REQUIRED_ENV.projectId || "karmyatra-unconfigured",
  storageBucket: REQUIRED_ENV.storageBucket || "karmyatra-unconfigured.invalid",
  messagingSenderId: REQUIRED_ENV.messagingSenderId || "0",
  appId: REQUIRED_ENV.appId || "1:0:web:unconfigured",
};

const app = getApps().find((candidate) => candidate.name === '[DEFAULT]') ?? initializeApp(firebaseConfig);

export const auth = getAuth(app);

// Google Calendar OAuth runs in an isolated, in-memory Firebase Auth instance.
// It must never link, replace, or reauthenticate the user's karmyatra. identity.
const calendarOAuthApp = getApps().find((candidate) => candidate.name === 'karmyatra-calendar-oauth')
  ?? initializeApp(firebaseConfig, 'karmyatra-calendar-oauth');
export const calendarOAuthAuth = getAuth(calendarOAuthApp);

// Modern Firestore offline cache setup replacing deprecated enableIndexedDbPersistence()
// Auto-detect long polling avoids QUIC HTTP/3 Listen stream resets and transport errors.
export const db = initializeFirestore(app, {
  experimentalAutoDetectLongPolling: true,
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager(),
  }),
});

if (isFirebaseConfigured) {
  installFirebaseNetworkResilience(db);
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope("profile");
googleProvider.addScope("email");
