import * as React from "react";
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInAnonymously,
  updateProfile,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import { auth, googleProvider } from "@/lib/firebase";
import { LOCAL_WORKSPACE_UID, openLocalDatabase } from "@/lib/storage/localDatabase";
import { localCache } from "@/lib/localCache";
import { isDesktopApp } from "@/lib/platform/runtime";

export type AppUser = Pick<User, "uid" | "email" | "displayName" | "photoURL" | "isAnonymous">;
const LOCAL_MODE_KEY = "karmyatra:workspace-mode:v1";
const LEGACY_LOCAL_MODE_KEY = "karmyatra:device-workspace";
const DEVICE_USER: AppUser = { uid: LOCAL_WORKSPACE_UID, email: null, displayName: "On-device workspace", photoURL: null, isAnonymous: false };

function getInitialWorkspaceMode(): boolean {
  try {
    if (localStorage.getItem(LOCAL_MODE_KEY) === 'device') return true;
    // Older web builds wrote the legacy flag after an explicit choice. Older
    // Tauri builds wrote it automatically at launch, so ignore it on desktop.
    return !isDesktopApp() && localStorage.getItem(LEGACY_LOCAL_MODE_KEY) === 'true';
  } catch { return false; }
}

interface AuthContextValue {
  user: AppUser | null;
  isLocalWorkspace: boolean;
  openDeviceWorkspace: () => Promise<void>;
  switchToAccountWorkspace: () => Promise<void>;
  loading: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, pass: string) => Promise<void>;
  signUpWithEmail: (email: string, pass: string, displayName?: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  signInAsGuest: () => Promise<void>;
  signOut: () => Promise<void>;
  isPINVerified: boolean;
  setPINVerified: (v: boolean) => void;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Account workspace is the desktop default. The device workspace is selected
  // only by an explicit saved preference, so Firebase can restore signed-in users.
  const [isLocalWorkspace, setLocalWorkspace] = React.useState(() => {
    return getInitialWorkspaceMode();
  });
  const [user, setUser] = React.useState<AppUser | null>(() => isLocalWorkspace ? DEVICE_USER : null);
  const [loading, setLoading] = React.useState(true);
  const [isPINVerified, setPINVerified] = React.useState(false);

  React.useEffect(() => {
    if (isLocalWorkspace) {
      let cancelled = false;
      openLocalDatabase().then(() => {
        if (cancelled) return;
        setUser(DEVICE_USER);
        setLoading(false);
      }).catch((error) => {
        if (cancelled) return;
        console.error('[Karmyatra] On-device storage could not start', error);
        setLocalWorkspace(false);
        setUser(null);
        setLoading(false);
      });
      return () => { cancelled = true; };
    }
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
  }, [isLocalWorkspace]);

  const openDeviceWorkspace = async () => {
    await openLocalDatabase();
    try {
      localStorage.setItem(LOCAL_MODE_KEY, 'device');
      localStorage.removeItem(LEGACY_LOCAL_MODE_KEY);
    } catch { /* The current session can still use the durable IndexedDB workspace. */ }
    localCache.setCachedUid(LOCAL_WORKSPACE_UID);
    setLocalWorkspace(true);
    setUser(DEVICE_USER);
    setLoading(false);
  };

  const switchToAccountWorkspace = async () => {
    try {
      localStorage.removeItem(LOCAL_MODE_KEY);
      localStorage.removeItem(LEGACY_LOCAL_MODE_KEY);
    } catch { /* Auth state still determines the account workspace for this session. */ }
    localCache.clearCachedUid();
    setLocalWorkspace(false);
    setUser(null);
    setLoading(true);
    setPINVerified(false);
  };

  const signInWithGoogle = async () => {
    await signInWithPopup(auth, googleProvider);
  };

  const signInWithEmail = async (email: string, pass: string) => {
    await signInWithEmailAndPassword(auth, email, pass);
  };

  const signUpWithEmail = async (email: string, pass: string, displayName?: string) => {
    const cred = await createUserWithEmailAndPassword(auth, email, pass);
    if (displayName && cred.user) {
      await updateProfile(cred.user, { displayName });
    }
  };

  const sendPasswordReset = async (email: string) => {
    await sendPasswordResetEmail(auth, email);
  };

  const signInAsGuest = async () => {
    await signInAnonymously(auth);
  };

  const signOut = async () => {
    const uid = user?.uid;
    if (isLocalWorkspace) {
      try {
        localStorage.removeItem(LOCAL_MODE_KEY);
        localStorage.removeItem(LEGACY_LOCAL_MODE_KEY);
      } catch { /* Continue sign-out if optional browser storage is unavailable. */ }
      await firebaseSignOut(auth);
      localCache.clearCachedUid();
      setLocalWorkspace(false);
      setUser(null);
      setLoading(true);
      setPINVerified(false);
      return;
    }
    await firebaseSignOut(auth);
    if (uid) localCache.clear(uid);
    localCache.clearCachedUid();
    setPINVerified(false);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLocalWorkspace,
        openDeviceWorkspace,
        switchToAccountWorkspace,
        loading,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        sendPasswordReset,
        signInAsGuest,
        signOut,
        isPINVerified,
        setPINVerified,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

