import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { getFirestore, enableIndexedDbPersistence } from "firebase/firestore";
import { initializeApp } from "firebase/app";

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyDrWoK3Y1_DevKdphCyhU8yC_NoO9FkzG8",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "journalsabhitak.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "journalsabhitak",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "journalsabhitak.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "664744074166",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:664744074166:web:b4b51db779c4d5c5a67f17",
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);

// Enable offline IndexedDB persistence for PWA offline operation
if (typeof window !== "undefined") {
  enableIndexedDbPersistence(db).catch((err) => {
    if (err.code === "failed-precondition") {
      // Multiple tabs open, persistence can only be enabled in one tab at a time.
      console.warn("[Firestore] Persistence warning: Multiple tabs open at once.");
    } else if (err.code === "unimplemented") {
      // Browser does not support all required features
      console.warn("[Firestore] Persistence warning: Browser lacks IndexedDb support.");
    } else {
      console.warn("[Firestore] Persistence warning:", err);
    }
  });
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope("profile");
googleProvider.addScope("email");
