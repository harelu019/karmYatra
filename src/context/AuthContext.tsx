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
import { localCache, type CachedSession } from "@/lib/localCache";
import { isDesktopApp } from "@/lib/platform/runtime";
import { adoptStartupWorkspace, beginStartupRun, completeStartupRun, getStartupProgress, reportStartupStep } from "@/lib/loadingCoordinator";
import { isTransientNetworkError, subscribeFirestoreNetwork, getFirestoreNetworkPaused } from "@/lib/firebaseNetwork";
import { flushOfflineIntents } from "@/lib/offlineIntentQueue";
import { clearBufferedCloudWrites, flushBufferedCloudWrites } from "@/lib/dataStore";
import { restoreDesktopWorkspaceSnapshotIfNeeded } from "@/lib/platform/desktopSnapshots";
import { toast } from "@/lib/toast";

async function releaseAlerts(uid?: string) {
  if (uid) await (await import('@/lib/alerts/service')).revokeWorkspaceAlerts(uid);
}

export type AppUser = Pick<User, "uid" | "email" | "displayName" | "photoURL" | "isAnonymous">;
const LOCAL_MODE_KEY = "karmyatra:workspace-mode:v1";
const LEGACY_LOCAL_MODE_KEY = "karmyatra:device-workspace";
const DEVICE_USER: AppUser = { uid: LOCAL_WORKSPACE_UID, email: null, displayName: "On-device workspace", photoURL: null, isAnonymous: false };

function sessionToAppUser(session: CachedSession): AppUser {
  return {
    uid: session.uid,
    email: session.email,
    displayName: session.displayName,
    photoURL: session.photoURL,
    isAnonymous: session.isAnonymous,
  };
}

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
  isOfflineSession: boolean;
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
  const initialOfflineCached = React.useMemo(() => {
    if (isLocalWorkspace) return null;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return localCache.getCachedSession();
    }
    return null;
  }, [isLocalWorkspace]);

  const [user, setUser] = React.useState<AppUser | null>(() =>
    isLocalWorkspace ? DEVICE_USER : initialOfflineCached ? sessionToAppUser(initialOfflineCached) : null,
  );
  const [isOfflineSession, setIsOfflineSession] = React.useState<boolean>(() => Boolean(initialOfflineCached));
  // A new browser session has no workspace to restore. Show sign-in immediately
  // while Firebase checks persistence; a returning offline cached account opens right away.
  const [loading, setLoading] = React.useState(() =>
    isLocalWorkspace ? true : initialOfflineCached ? false : Boolean(localCache.getCachedUid()),
  );
  const [authError, setAuthError] = React.useState<string | null>(null);
  const [pinSession, setPINSession] = React.useState<PromisePINSession | null>(null);
  const pinUserRef = React.useRef(user?.uid);
  pinUserRef.current = user?.uid;
  const explicitSignOutRef = React.useRef(false);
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
      openLocalDatabase()
        .then(() => restoreDesktopWorkspaceSnapshotIfNeeded(LOCAL_WORKSPACE_UID))
        .then((snapshotResult) => {
          if (cancelled) return;
          if (snapshotResult.restored) {
            toast('Workspace recovered', {
              id: 'desktop-snapshot-restored',
              description: 'Restored on-device workspace from your local desktop snapshot.',
            });
          }
          setIsOfflineSession(false);
          setAuthError(null);
          setUser(DEVICE_USER);
          setLoading(false);
          reportStartupStep('storage', 'complete', 'Local workspace storage is ready', runId);
        })
        .catch((error) => {
          if (cancelled) return;
          console.error('[karmyatra.] On-device storage could not start', error);
          setAuthError(error instanceof Error ? error.message : 'On-device storage could not start');
          reportStartupStep('storage', 'fallback', 'On-device storage could not open', runId);
          setLocalWorkspace(false);
          setIsOfflineSession(false);
          setUser(null);
          setLoading(false);
        });
      return () => { cancelled = true; };
    }

    const cachedAtBoot = localCache.getCachedSession();
    const isOfflineAtBoot = typeof navigator !== 'undefined' && navigator.onLine === false;
    let runId = ensureStartupRun(cachedAtBoot && isOfflineAtBoot ? `account:${cachedAtBoot.uid}` : 'account');

    if (cachedAtBoot && isOfflineAtBoot) {
      setIsOfflineSession(true);
      setUser(sessionToAppUser(cachedAtBoot));
      setLoading(false);
      setAuthError(null);
      reportStartupStep('identity', 'complete', 'Restored last signed-in workspace offline', runId);
      reportStartupStep('storage', 'complete', 'Offline workspace cache is ready', runId);
      void openLocalDatabase()
        .then(() => restoreDesktopWorkspaceSnapshotIfNeeded(cachedAtBoot.uid))
        .catch(() => {});
    } else {
      reportStartupStep('identity', 'running', 'Checking your account session', runId);
    }

    let cancelled = false;
    let sessionTimedOut = false;
    const authTimeout = window.setTimeout(() => {
      if (cancelled) return;
      const latestCached = localCache.getCachedSession();
      if (latestCached) {
        const offlineKey = `account:${latestCached.uid}`;
        startupWorkspaceKey.current = offlineKey;
        runId = adoptStartupWorkspace(offlineKey, getStartupProgress().runId);
        startupRunId.current = runId;
        setIsOfflineSession(true);
        setAuthError(null);
        setUser(sessionToAppUser(latestCached));
        setLoading(false);
        reportStartupStep('identity', 'fallback', 'Restored cached workspace while network is unreachable', runId);
        reportStartupStep('storage', 'complete', 'Offline workspace cache is ready', runId);
        return;
      }
      sessionTimedOut = true;
      setAuthError('Account session restoration is taking longer than expected. Sign in again or open the on-device workspace.');
      setIsOfflineSession(false);
      setUser(null);
      setLoading(false);
      reportStartupStep('identity', 'fallback', 'Account session is taking longer than expected', runId);
      reportStartupStep('storage', 'complete', 'Sign-in options are available', runId);
      completeStartupRun('Sign-in options are ready', runId);
    }, 15_000);

    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (cancelled) return;
      window.clearTimeout(authTimeout);

      if (firebaseUser) {
        explicitSignOutRef.current = false;
        const resolvedWorkspace = `account:${firebaseUser.uid}`;
        const currentProgress = getStartupProgress();
        if (currentProgress.workspaceKey === 'account' && currentProgress.status === 'loading') {
          startupWorkspaceKey.current = resolvedWorkspace;
          runId = adoptStartupWorkspace(resolvedWorkspace, currentProgress.runId);
          startupRunId.current = runId;
        } else if (currentProgress.workspaceKey !== resolvedWorkspace || currentProgress.status === 'ready') {
          runId = ensureStartupRun(resolvedWorkspace);
        }
        localCache.setCachedSession({
          uid: firebaseUser.uid,
          email: firebaseUser.email,
          displayName: firebaseUser.displayName,
          photoURL: firebaseUser.photoURL,
          isAnonymous: firebaseUser.isAnonymous,
        });
        void openLocalDatabase()
          .then(() => restoreDesktopWorkspaceSnapshotIfNeeded(firebaseUser.uid))
          .catch(() => {});
        setIsOfflineSession(false);
        setAuthError(null);
        setUser(firebaseUser);
        clearPINVerification();
        setLoading(false);
        reportStartupStep('identity', 'complete', 'Account session restored', runId);
        reportStartupStep('storage', 'complete', 'Cloud workspace is ready', runId);
        return;
      }

      // Firebase returned null: if offline and we didn't explicitly sign out, keep
      // the last signed-in session open from cache rather than locking the user out.
      const fallbackCached = !explicitSignOutRef.current ? localCache.getCachedSession() : null;
      const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (fallbackCached && offlineNow) {
        const offlineKey = `account:${fallbackCached.uid}`;
        startupWorkspaceKey.current = offlineKey;
        runId = adoptStartupWorkspace(offlineKey, getStartupProgress().runId);
        startupRunId.current = runId;
        setIsOfflineSession(true);
        setAuthError(null);
        setUser(sessionToAppUser(fallbackCached));
        setLoading(false);
        reportStartupStep('identity', 'complete', 'Restored last signed-in workspace offline', runId);
        reportStartupStep('storage', 'complete', 'Offline workspace cache is ready', runId);
        return;
      }

      // Genuine signed-out state while online (or explicit offline sign-out)
      const prev = localCache.getCachedUid();
      if (prev) {
        void releaseAlerts(prev).catch(err => console.error('[alerts] Workspace revocation failed', err));
        localCache.clear(prev);
      }
      localCache.clearCachedUid();
      if (!sessionTimedOut) setAuthError(null);
      setIsOfflineSession(false);
      setUser(null);
      clearPINVerification();
      setLoading(false);
      reportStartupStep('identity', 'complete', 'Sign-in options are ready', runId);
      reportStartupStep('storage', 'complete', 'Waiting for a workspace choice', runId);
      completeStartupRun('Sign-in options are ready', runId);
    }, (error) => {
      if (cancelled) return;
      window.clearTimeout(authTimeout);
      const fallbackCached = localCache.getCachedSession();
      if (fallbackCached && isTransientNetworkError(error)) {
        const offlineKey = `account:${fallbackCached.uid}`;
        startupWorkspaceKey.current = offlineKey;
        runId = adoptStartupWorkspace(offlineKey, getStartupProgress().runId);
        startupRunId.current = runId;
        setIsOfflineSession(true);
        setAuthError(null);
        setUser(sessionToAppUser(fallbackCached));
        setLoading(false);
        reportStartupStep('identity', 'fallback', 'Restored cached workspace offline', runId);
        reportStartupStep('storage', 'complete', 'Offline workspace cache is ready', runId);
        return;
      }
      const message = error instanceof Error ? error.message : 'Your account session could not be restored.';
      setAuthError(message);
      setIsOfflineSession(false);
      setUser(null);
      setLoading(false);
      reportStartupStep('identity', 'fallback', 'Account session could not be restored', runId);
      reportStartupStep('storage', 'complete', 'Sign-in options are available', runId);
    });

    return () => { cancelled = true; window.clearTimeout(authTimeout); unsubscribe(); };
  }, [isLocalWorkspace, ensureStartupRun, clearPINVerification]);

  // Flush queued transactional offline intents whenever a live cloud auth session
  // is online and Firestore network is active.
  React.useEffect(() => {
    if (!user?.uid || isLocalWorkspace || isOfflineSession) return;
    const uid = user.uid;
    const triggerFlush = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (getFirestoreNetworkPaused()) return;
      if (auth.currentUser?.uid !== uid) return;
      void flushOfflineIntents(uid).then((result) => {
        if (result.flushed > 0) {
          toast.success(
            `Synced ${result.flushed} queued offline change${result.flushed === 1 ? '' : 's'}`,
            { id: 'offline-intents-flushed' },
          );
        }
        if (result.failed > 0) {
          toast.warning(
            `${result.failed} queued change${result.failed === 1 ? '' : 's'} need${result.failed === 1 ? 's' : ''} review`,
            { id: 'offline-intents-failed' },
          );
        }
      }).catch(() => {});
    };
    triggerFlush();
    const stopFirestore = subscribeFirestoreNetwork((paused) => {
      if (!paused) triggerFlush();
    });
    window.addEventListener('online', triggerFlush);
    return () => {
      stopFirestore();
      window.removeEventListener('online', triggerFlush);
    };
  }, [user?.uid, isLocalWorkspace, isOfflineSession]);

  const openDeviceWorkspace = async () => {
    const runId = ensureStartupRun('device');
    reportStartupStep('identity', 'complete', 'On-device workspace selected', runId);
    reportStartupStep('storage', 'running', 'Opening your local database', runId);
    try {
      await openLocalDatabase();
      await restoreDesktopWorkspaceSnapshotIfNeeded(LOCAL_WORKSPACE_UID);
    } catch (error) {
      reportStartupStep('storage', 'fallback', 'On-device storage could not open', runId);
      throw error;
    }
    try {
      localStorage.setItem(LOCAL_MODE_KEY, 'device');
      localStorage.removeItem(LEGACY_LOCAL_MODE_KEY);
    } catch { /* The current session can still use the durable IndexedDB workspace. */ }
    if (!isLocalWorkspace && user?.uid) {
      await flushBufferedCloudWrites().catch(() => {});
      clearBufferedCloudWrites();
    }
    if (user?.uid !== LOCAL_WORKSPACE_UID) await releaseAlerts(user?.uid);
    localCache.setCachedUid(LOCAL_WORKSPACE_UID);
    setLocalWorkspace(true);
    setIsOfflineSession(false);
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
    setIsOfflineSession(false);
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
    explicitSignOutRef.current = true;
    if (!isLocalWorkspace) {
      await flushBufferedCloudWrites().catch(() => {});
      clearBufferedCloudWrites();
    }
    await releaseAlerts(uid);
    if (isLocalWorkspace) {
      try {
        localStorage.removeItem(LOCAL_MODE_KEY);
        localStorage.removeItem(LEGACY_LOCAL_MODE_KEY);
      } catch { /* Continue sign-out if optional browser storage is unavailable. */ }
      try { await firebaseSignOut(auth); } catch { /* Offline sign-out still leaves device workspace. */ }
      localCache.clearCachedUid();
      setLocalWorkspace(false);
      setIsOfflineSession(false);
      setUser(null);
      setLoading(false);
      clearPINVerification();
      return;
    }
    if (uid) localCache.clear(uid);
    localCache.clearCachedUid();
    setIsOfflineSession(false);
    setUser(null);
    clearPINVerification();
    try {
      await firebaseSignOut(auth);
    } catch {
      // Allow signing out cleanly even while offline.
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLocalWorkspace,
        isOfflineSession,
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

