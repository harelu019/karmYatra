import { getAuth, GoogleAuthProvider } from "firebase/auth";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from "firebase/firestore";
import { getApps, initializeApp } from "firebase/app";
import { installFirebaseNetworkResilience } from "./firebaseNetwork";

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyDrWoK3Y1_DevKdphCyhU8yC_NoO9FkzG8",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "journalsabhitak.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "journalsabhitak",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "journalsabhitak.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "664744074166",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:664744074166:web:b4b51db779c4d5c5a67f17",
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

installFirebaseNetworkResilience(db);

export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope("profile");
googleProvider.addScope("email");
