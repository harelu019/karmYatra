import { verifiedPromisePINHash, type PromisePINSession } from '@/utils/dayReviewPromiseAccess';
import * as React from "react";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInAnonymously,
  updateProfile,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import { auth, googleProvider } from "@/lib/firebase";
import { authenticateGoogle } from "@/lib/platform/googleAuth";
import { LOCAL_WORKSPACE_UID, openLocalDatabase } from "@/lib/storage/localDatabase";
import { localCache } from "@/lib/localCache";
import { isDesktopApp } from "@/lib/platform/runtime";
import { adoptStartupWorkspace, beginStartupRun, completeStartupRun, getStartupProgress, reportStartupStep } from "@/lib/loadingCoordinator";

async function releaseAlerts(uid?: string) {
  if (uid) await (await import('@/lib/alerts/service')).revokeWorkspaceAlerts(uid);
}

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
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, pass: string) => Promise<void>;
  signUpWithEmail: (email: string, pass: string, displayName?: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  signInAsGuest: () => Promise<void>;
  signOut: () => Promise<void>;
  isPINVerified: boolean;
  verifiedPINHash: string | null;
  verifyPINForSession: (hash: string, uid: string) => void;
  clearPINVerification: () => void;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Account workspace is the desktop default. The device workspace is selected
  // only by an explicit saved preference, so Firebase can restore signed-in users.
  const [isLocalWorkspace, setLocalWorkspace] = React.useState(() => {
    return getInitialWorkspaceMode();
  });
  const [user, setUser] = React.useState<AppUser | null>(() => isLocalWorkspace ? DEVICE_USER : null);
  // A new browser session has no workspace to restore. Show sign-in immediately
  // while Firebase checks persistence; a returning account still uses the gate.
  const [loading, setLoading] = React.useState(() => isLocalWorkspace || Boolean(localCache.getCachedUid()));
  const [authError, setAuthError] = React.useState<string | null>(null);
  const [pinSession, setPINSession] = React.useState<PromisePINSession | null>(null);
  const pinUserRef = React.useRef(user?.uid);
  pinUserRef.current = user?.uid;
  const verifiedPINHash = verifiedPromisePINHash(pinSession, user?.uid);
  const isPINVerified = verifiedPINHash !== null;
  const clearPINVerification = React.useCallback(() => setPINSession(null), []);
  const verifyPINForSession = React.useCallback((hash: string, uid: string) => {
    if (hash && uid && pinUserRef.current === uid) setPINSession({ uid, hash });
  }, []);
  const startupRunId = React.useRef(0);
  const startupWorkspaceKey = React.useRef('');

  const ensureStartupRun = React.useCallback((workspaceKey: string) => {
    const current = getStartupProgress();
    if (startupWorkspaceKey.current === workspaceKey && current.workspaceKey === workspaceKey) return current.runId;
    startupWorkspaceKey.current = workspaceKey;
    startupRunId.current = beginStartupRun(workspaceKey);
    return startupRunId.current;
  }, []);

  React.useEffect(() => {
    if (isLocalWorkspace) {
      const runId = ensureStartupRun('device');
      reportStartupStep('identity', 'complete', 'On-device workspace selected', runId);
      reportStartupStep('storage', 'running', 'Opening your local database', runId);
      let cancelled = false;
      openLocalDatabase().then(() => {
        if (cancelled) return;
        setAuthError(null);
        setUser(DEVICE_USER);
        setLoading(false);
        reportStartupStep('storage', 'complete', 'Local workspace storage is ready', runId);
      }).catch((error) => {
        if (cancelled) return;
        console.error('[Karmyatra] On-device storage could not start', error);
        setAuthError(error instanceof Error ? error.message : 'On-device storage could not start');
        reportStartupStep('storage', 'fallback', 'On-device storage could not open', runId);
        setLocalWorkspace(false);
        setUser(null);
        setLoading(false);
      });
      return () => { cancelled = true; };
    }
    let runId = ensureStartupRun('account');
    reportStartupStep('identity', 'running', 'Checking your account session', runId);
    let cancelled = false;
    let sessionTimedOut = false;
    const authTimeout = window.setTimeout(() => {
      if (cancelled) return;
      sessionTimedOut = true;
      setAuthError('Account session restoration is taking longer than expected. Sign in again or open the on-device workspace.');
      setUser(null);
      setLoading(false);
      reportStartupStep('identity', 'fallback', 'Account session is taking longer than expected', runId);
      reportStartupStep('storage', 'complete', 'Sign-in options are available', runId);
      completeStartupRun('Sign-in options are ready', runId);
    }, 15_000);
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (cancelled) return;
      window.clearTimeout(authTimeout);
      const resolvedWorkspace = firebaseUser ? `account:${firebaseUser.uid}` : 'account-login';
      const currentProgress = getStartupProgress();
      if (firebaseUser && currentProgress.workspaceKey === 'account' && currentProgress.status === 'loading') {
        startupWorkspaceKey.current = resolvedWorkspace;
        runId = adoptStartupWorkspace(resolvedWorkspace, currentProgress.runId);
        startupRunId.current = runId;
      } else if (firebaseUser && (currentProgress.workspaceKey !== resolvedWorkspace || currentProgress.status === 'ready')) {
        runId = ensureStartupRun(resolvedWorkspace);
      }
      if (firebaseUser) {
        localCache.setCachedUid(firebaseUser.uid);
      } else {
        // Signed out — clear cached uid so next open goes to login
        const prev = localCache.getCachedUid();
        if (prev) {
          void releaseAlerts(prev).catch(err => console.error('[alerts] Workspace revocation failed', err));
          localCache.clear(prev);
        }
        localCache.clearCachedUid();
      }
      if (firebaseUser || !sessionTimedOut) setAuthError(null);
      setUser(firebaseUser);
      clearPINVerification();
      setLoading(false);
      reportStartupStep('identity', 'complete', firebaseUser ? 'Account session restored' : 'Sign-in options are ready', runId);
      reportStartupStep('storage', 'complete', firebaseUser ? 'Cloud workspace is ready' : 'Waiting for a workspace choice', runId);
      if (!firebaseUser) completeStartupRun('Sign-in options are ready', runId);
    }, (error) => {
      if (cancelled) return;
      window.clearTimeout(authTimeout);
      const message = error instanceof Error ? error.message : 'Your account session could not be restored.';
      setAuthError(message);
      setUser(null);
      setLoading(false);
      reportStartupStep('identity', 'fallback', 'Account session could not be restored', runId);
      reportStartupStep('storage', 'complete', 'Sign-in options are available', runId);
    });
    return () => { cancelled = true; window.clearTimeout(authTimeout); unsubscribe(); };
  }, [isLocalWorkspace, ensureStartupRun]);

  const openDeviceWorkspace = async () => {
    const runId = ensureStartupRun('device');
    reportStartupStep('identity', 'complete', 'On-device workspace selected', runId);
    reportStartupStep('storage', 'running', 'Opening your local database', runId);
    try {
      await openLocalDatabase();
    } catch (error) {
      reportStartupStep('storage', 'fallback', 'On-device storage could not open', runId);
      throw error;
    }
    try {
      localStorage.setItem(LOCAL_MODE_KEY, 'device');
      localStorage.removeItem(LEGACY_LOCAL_MODE_KEY);
    } catch { /* The current session can still use the durable IndexedDB workspace. */ }
    if (user?.uid !== LOCAL_WORKSPACE_UID) await releaseAlerts(user?.uid);
    localCache.setCachedUid(LOCAL_WORKSPACE_UID);
    setLocalWorkspace(true);
    setAuthError(null);
    setUser(DEVICE_USER);
    setLoading(false);
    reportStartupStep('storage', 'complete', 'Local workspace storage is ready', runId);
  };

  const switchToAccountWorkspace = async () => {
    await releaseAlerts(user?.uid);
    try {
      localStorage.removeItem(LOCAL_MODE_KEY);
      localStorage.removeItem(LEGACY_LOCAL_MODE_KEY);
    } catch { /* Auth state still determines the account workspace for this session. */ }
    localCache.clearCachedUid();
    setLocalWorkspace(false);
    setAuthError(null);
    setUser(null);
    setLoading(true);
    clearPINVerification();
  };

  const signInWithGoogle = async () => {
    await authenticateGoogle(auth, googleProvider);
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
    await releaseAlerts(uid);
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
      clearPINVerification();
      return;
    }
    await firebaseSignOut(auth);
    if (uid) localCache.clear(uid);
    localCache.clearCachedUid();
    clearPINVerification();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLocalWorkspace,
        openDeviceWorkspace,
        switchToAccountWorkspace,
        loading,
        authError,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        sendPasswordReset,
        signInAsGuest,
        signOut,
        isPINVerified,
        verifiedPINHash,
        verifyPINForSession,
        clearPINVerification,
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

