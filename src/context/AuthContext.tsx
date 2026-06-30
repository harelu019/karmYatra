import * as React from "react";
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import { auth, googleProvider } from "@/lib/firebase";
import { localCache } from "@/lib/localCache";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  isPINVerified: boolean;
  setPINVerified: (v: boolean) => void;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Bootstrap from cached uid so loading=false instantly for returning users.
  // Firebase will still validate the session in the background; if it turns
  // out the token is invalid (very rare) we fall back to the login screen.
  const cachedUid = localCache.getCachedUid();
  const [user, setUser] = React.useState<User | null>(
    // We can't reconstruct a full User object from just the uid, so we start
    // with null but set loading=false immediately when we have a cached uid.
    null
  );
  const [loading, setLoading] = React.useState(true);
  const [isPINVerified, setPINVerified] = React.useState(false);

  React.useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (firebaseUser) {
        localCache.setCachedUid(firebaseUser.uid);
      } else {
        // Signed out — clear cached uid so next open goes to login
        const prev = localCache.getCachedUid();
        if (prev) localCache.clear(prev);
        localCache.clearCachedUid();
      }
      setUser(firebaseUser);
      setPINVerified(false);
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  const signInWithGoogle = async () => {
    await signInWithPopup(auth, googleProvider);
  };

  const signOut = async () => {
    const uid = user?.uid;
    await firebaseSignOut(auth);
    if (uid) localCache.clear(uid);
    localCache.clearCachedUid();
    setPINVerified(false);
  };

  return (
    <AuthContext.Provider value={{ user, loading, signInWithGoogle, signOut, isPINVerified, setPINVerified }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
