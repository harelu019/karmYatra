import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { getFirestore } from "firebase/firestore"; // ← add this// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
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
export const db = getFirestore(app); // ← add this
export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope("profile");
googleProvider.addScope("email");
