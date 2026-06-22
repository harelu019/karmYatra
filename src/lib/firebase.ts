import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyDrWoK3Y1_DevKdphCyhU8yC_NoO9FkzG8",
  authDomain: "journalsabhitak.firebaseapp.com",
  projectId: "journalsabhitak",
  storageBucket: "journalsabhitak.firebasestorage.app",
  messagingSenderId: "664744074166",
  appId: "1:664744074166:web:b4b51db779c4d5c5a67f17",
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

// Ask for profile + email scopes
googleProvider.addScope("profile");
googleProvider.addScope("email");
