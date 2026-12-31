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
import { auth, db, googleProvider, isFirebaseConfigured, missingFirebaseEnvVars } from "@/lib/firebase";
import { authenticateGoogle } from "@/lib/platform/googleAuth";
import { LOCAL_WORKSPACE_UID, openLocalDatabase, readAccountOutbox } from "@/lib/storage/localDatabase";
import { localCache, type CachedSession } from "@/lib/localCache";
import { isDesktopApp } from "@/lib/platform/runtime";
import { adoptStartupWorkspace, beginStartupRun, completeStartupRun, getStartupProgress, reportStartupStep } from "@/lib/loadingCoordinator";
import { isTransientNetworkError, subscribeFirestoreNetwork, getFirestoreNetworkPaused, setFirestoreWorkspaceEnabled } from "@/lib/firebaseNetwork";
import { flushOfflineIntents, subscribeOfflineIntents } from "@/lib/offlineIntentQueue";
import { activateAccountSync, clearBufferedCloudWrites, subscribeCloudWriteHealth } from "@/lib/dataStore";
import { restoreDesktopWorkspaceSnapshotIfNeeded } from "@/lib/platform/desktopSnapshots";
import { migrateWorkspaceCache } from '@/lib/storage/workspaceMigration';
import { hydrateDeviceState } from '@/lib/storage/deviceState';
import { toast } from "@/lib/toast";

async function prepareWorkspaceStorage(uid: string) {
  await openLocalDatabase();
  await restoreDesktopWorkspaceSnapshotIfNeeded(uid);
  if (uid !== LOCAL_WORKSPACE_UID) await migrateWorkspaceCache(uid, db);
  await hydrateDeviceState(uid);
  await localCache.preloadUserCache(uid);
}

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

  const [user, setUser] = React.useState<AppUser | null>(null);
  const [isOfflineSession, setIsOfflineSession] = React.useState<boolean>(() => Boolean(initialOfflineCached));
  // Mount workspace providers after durable timer state and documents hydrate.
  const [loading, setLoading] = React.useState(true);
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
  const preparedStorage = React.useRef<{ uid: string; promise: Promise<void> } | null>(null);
  const prepareStorage = React.useCallback((uid: string) => {
    if (preparedStorage.current?.uid === uid) return preparedStorage.current.promise;
    const promise = prepareWorkspaceStorage(uid);
    preparedStorage.current = { uid, promise };
    void promise.catch(() => {
      if (preparedStorage.current?.promise === promise) preparedStorage.current = null;
    });
    return promise;
  }, []);

  const ensureStartupRun = React.useCallback((workspaceKey: string) => {
    const current = getStartupProgress();
    if (startupWorkspaceKey.current === workspaceKey && current.workspaceKey === workspaceKey) return current.runId;
    startupWorkspaceKey.current = workspaceKey;
    startupRunId.current = beginStartupRun(workspaceKey);
    return startupRunId.current;
  }, []);

  const userUid = user?.uid ?? null;
  React.useLayoutEffect(() => {
    activateAccountSync(db, !isLocalWorkspace && userUid ? userUid : null);
    setFirestoreWorkspaceEnabled(Boolean(!isLocalWorkspace && userUid && auth.currentUser?.uid === userUid));
  }, [userUid, isLocalWorkspace, isOfflineSession]);

  React.useEffect(() => {
    if (isLocalWorkspace) {
      const runId = ensureStartupRun('device');
      reportStartupStep('identity', 'complete', 'On-device workspace selected', runId);
      reportStartupStep('storage', 'running', 'Opening your local database', runId);
      let cancelled = false;
      prepareStorage(LOCAL_WORKSPACE_UID)
        .then(() => {
          if (cancelled) return;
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

    if (!isFirebaseConfigured) {
      const runId = ensureStartupRun('account');
      setFirestoreWorkspaceEnabled(false);
      activateAccountSync(db, null);
      setIsOfflineSession(false);
      setUser(null);
      setAuthError(`Cloud sign-in is disabled until ${missingFirebaseEnvVars.join(', ')} are configured. You can use the on-device workspace anytime.`);
      setLoading(false);
      reportStartupStep('identity', 'complete', 'On-device workspace ready', runId);
      reportStartupStep('storage', 'complete', 'Waiting for a workspace choice', runId);
      completeStartupRun('Sign-in options are ready', runId);
      return;
    }

    const cachedAtBoot = localCache.getCachedSession();
    const isOfflineAtBoot = typeof navigator !== 'undefined' && navigator.onLine === false;
    let runId = ensureStartupRun(cachedAtBoot && isOfflineAtBoot ? `account:${cachedAtBoot.uid}` : 'account');

    let cancelled = false;
    let identityRevision = 0;
    const prepareIdentity = async (uid: string, revision: number) => {
      try {
        await prepareStorage(uid);
        return !cancelled && revision === identityRevision && !explicitSignOutRef.current;
      } catch (failure) {
        if (!cancelled && revision === identityRevision) {
          setAuthError(failure instanceof Error ? failure.message : 'Your local workspace could not open.');
          setUser(null);
          setLoading(false);
          reportStartupStep('storage', 'fallback', 'Local workspace storage could not open', runId);
        }
        return false;
      }
    };
    if (cachedAtBoot && isOfflineAtBoot) {
      reportStartupStep('identity', 'complete', 'Restored last signed-in workspace offline', runId);
      reportStartupStep('storage', 'running', 'Opening your saved workspace', runId);
      void prepareIdentity(cachedAtBoot.uid, identityRevision).then(available => {
        if (!available) return;
        localCache.setCachedUid(cachedAtBoot.uid);
        activateAccountSync(db, cachedAtBoot.uid);
        setIsOfflineSession(true); setUser(sessionToAppUser(cachedAtBoot)); setLoading(false); setAuthError(null);
        reportStartupStep('storage', 'complete', 'Offline workspace is ready', runId);
      });
    } else {
      reportStartupStep('identity', 'running', 'Checking your account session', runId);
    }

    let sessionTimedOut = false;
    const authTimeout = window.setTimeout(async () => {
      if (cancelled) return;
      const latestCached = localCache.getCachedSession();
      if (latestCached) {
        const revision = ++identityRevision;
        if (!(await prepareIdentity(latestCached.uid, revision))) return;
        const offlineKey = `account:${latestCached.uid}`;
        startupWorkspaceKey.current = offlineKey;
        runId = adoptStartupWorkspace(offlineKey, getStartupProgress().runId);
        startupRunId.current = runId;
        localCache.setCachedUid(latestCached.uid);
        activateAccountSync(db, latestCached.uid);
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
    }, cachedAtBoot ? 3_000 : 15_000);

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (cancelled) return;
      window.clearTimeout(authTimeout);
      const revision = ++identityRevision;

      if (firebaseUser) {
        if (explicitSignOutRef.current) return;
        if (!(await prepareIdentity(firebaseUser.uid, revision))) return;
        if (auth.currentUser?.uid !== firebaseUser.uid) return;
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
        activateAccountSync(db, firebaseUser.uid);
        setFirestoreWorkspaceEnabled(true);
        setIsOfflineSession(false);
        setAuthError(null);
        if (pinUserRef.current !== firebaseUser.uid) clearPINVerification();
        setUser(firebaseUser);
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
        if (!(await prepareIdentity(fallbackCached.uid, revision))) return;
        const offlineKey = `account:${fallbackCached.uid}`;
        startupWorkspaceKey.current = offlineKey;
        runId = adoptStartupWorkspace(offlineKey, getStartupProgress().runId);
        startupRunId.current = runId;
        localCache.setCachedUid(fallbackCached.uid);
        activateAccountSync(db, fallbackCached.uid);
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
      activateAccountSync(db, null);
      setFirestoreWorkspaceEnabled(false);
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
    }, async (error) => {
      if (cancelled) return;
      window.clearTimeout(authTimeout);
      const revision = ++identityRevision;
      const fallbackCached = !explicitSignOutRef.current ? localCache.getCachedSession() : null;
      if (fallbackCached && isTransientNetworkError(error)) {
        if (!(await prepareIdentity(fallbackCached.uid, revision))) return;
        const offlineKey = `account:${fallbackCached.uid}`;
        startupWorkspaceKey.current = offlineKey;
        runId = adoptStartupWorkspace(offlineKey, getStartupProgress().runId);
        startupRunId.current = runId;
        localCache.setCachedUid(fallbackCached.uid);
        activateAccountSync(db, fallbackCached.uid);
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
  }, [isLocalWorkspace, ensureStartupRun, clearPINVerification, prepareStorage]);

  // Flush queued transactional offline intents whenever a live cloud auth session
  // is online and Firestore network is active.
  React.useEffect(() => {
    if (!user?.uid || isLocalWorkspace || isOfflineSession) return;
    const uid = user.uid;
    let disposed = false;
    let flushing = false;
    let flushRequested = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const triggerFlush = () => {
      if (disposed) return;
      if (flushing) { flushRequested = true; return; }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (getFirestoreNetworkPaused()) return;
      if (auth.currentUser?.uid !== uid) return;
      flushing = true;
      void readAccountOutbox(uid).then(records => {
        if (disposed || records.some(record => record.state === 'conflict' || record.state === 'failed')) return { flushed: 0, failed: 0 };
        return flushOfflineIntents(uid);
      }).then((result) => {
        if (disposed) return;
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
      }).catch(() => {}).finally(() => {
        flushing = false;
        if (flushRequested) {
          flushRequested = false;
          scheduleFlush();
        }
      });
    };
    const scheduleFlush = () => {
      if (disposed || navigator.onLine === false || getFirestoreNetworkPaused()) return;
      clearTimeout(timer);
      // New actions are already durable. A short window groups rapid changes
      // and also lets freshly committed account documents reach the outbox.
      timer = setTimeout(triggerFlush, 1000);
    };
    triggerFlush();
    const stopFirestore = subscribeFirestoreNetwork((paused) => {
      if (!paused) triggerFlush();
    });
    window.addEventListener('online', triggerFlush);
    const stopIntents = subscribeOfflineIntents(scheduleFlush);
    let hadAccountWork = false;
    const stopAccountHealth = subscribeCloudWriteHealth(health => {
      const busy = health.bufferedWrites + health.pendingWrites > 0;
      if (hadAccountWork && !busy) scheduleFlush();
      hadAccountWork = busy;
    });
    return () => {
      disposed = true;
      clearTimeout(timer);
      stopIntents();
      stopAccountHealth();
      stopFirestore();
      window.removeEventListener('online', triggerFlush);
    };
  }, [user?.uid, isLocalWorkspace, isOfflineSession]);

  const openDeviceWorkspace = async () => {
    const runId = ensureStartupRun('device');
    reportStartupStep('identity', 'complete', 'On-device workspace selected', runId);
    reportStartupStep('storage', 'running', 'Opening your local database', runId);
    try {
      await prepareStorage(LOCAL_WORKSPACE_UID);
    } catch (error) {
      reportStartupStep('storage', 'fallback', 'On-device storage could not open', runId);
      throw error;
    }
    try {
      localStorage.setItem(LOCAL_MODE_KEY, 'device');
      localStorage.removeItem(LEGACY_LOCAL_MODE_KEY);
    } catch { /* The current session can still use the durable IndexedDB workspace. */ }
    if (!isLocalWorkspace && user?.uid) {
      activateAccountSync(db, null);
      setFirestoreWorkspaceEnabled(false);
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
    explicitSignOutRef.current = false;
    activateAccountSync(db, null);
    await releaseAlerts(user?.uid);
    try {
      localStorage.removeItem(LOCAL_MODE_KEY);
      localStorage.removeItem(LEGACY_LOCAL_MODE_KEY);
    } catch { /* Auth state still determines the account workspace for this session. */ }
    // The account was not signed out when switching to the device workspace.
    // Preserve the previous identity so it can still open without a network.
    const lastAccount = localCache.getCachedSession();
    if (lastAccount) localCache.setCachedUid(lastAccount.uid);
    else localCache.clearCachedUid();
    setLocalWorkspace(false);
    setIsOfflineSession(false);
    setAuthError(null);
    setUser(null);
    setLoading(true);
    clearPINVerification();
  };

  const assertCloudConfigured = () => {
    if (!isFirebaseConfigured) {
      throw new Error(`Cloud sign-in requires ${missingFirebaseEnvVars.join(', ')} in your environment configuration.`);
    }
  };

  const signInWithGoogle = async () => {
    assertCloudConfigured();
    explicitSignOutRef.current = false;
    await authenticateGoogle(auth, googleProvider);
  };

  const signInWithEmail = async (email: string, pass: string) => {
    assertCloudConfigured();
    explicitSignOutRef.current = false;
    await signInWithEmailAndPassword(auth, email, pass);
  };

  const signUpWithEmail = async (email: string, pass: string, displayName?: string) => {
    assertCloudConfigured();
    explicitSignOutRef.current = false;
    const cred = await createUserWithEmailAndPassword(auth, email, pass);
    if (displayName && cred.user) {
      await updateProfile(cred.user, { displayName });
    }
  };

  const sendPasswordReset = async (email: string) => {
    assertCloudConfigured();
    await sendPasswordResetEmail(auth, email);
  };

  const signInAsGuest = async () => {
    assertCloudConfigured();
    explicitSignOutRef.current = false;
    await signInAnonymously(auth);
  };

  const signOut = async () => {
    const uid = user?.uid;
    explicitSignOutRef.current = true;
    preparedStorage.current = null;
    setFirestoreWorkspaceEnabled(false);
    if (!isLocalWorkspace) {
      activateAccountSync(db, null);
      clearBufferedCloudWrites();
    }
    try {
      await releaseAlerts(uid);
    } catch (error) {
      explicitSignOutRef.current = false;
      if (!isLocalWorkspace && uid) {
        activateAccountSync(db, uid);
        setFirestoreWorkspaceEnabled(auth.currentUser?.uid === uid);
      }
      throw error;
    }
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

  // Keep action identities stable across AuthProvider re-renders so consumers do not churn.
  const actionsRef = React.useRef({ openDeviceWorkspace, switchToAccountWorkspace, signInWithGoogle, signInWithEmail, signUpWithEmail, sendPasswordReset, signInAsGuest, signOut });
  actionsRef.current = { openDeviceWorkspace, switchToAccountWorkspace, signInWithGoogle, signInWithEmail, signUpWithEmail, sendPasswordReset, signInAsGuest, signOut };
  const stableActions = React.useMemo(() => ({
    openDeviceWorkspace: () => actionsRef.current.openDeviceWorkspace(),
    switchToAccountWorkspace: () => actionsRef.current.switchToAccountWorkspace(),
    signInWithGoogle: () => actionsRef.current.signInWithGoogle(),
    signInWithEmail: (email: string, pass: string) => actionsRef.current.signInWithEmail(email, pass),
    signUpWithEmail: (email: string, pass: string, displayName?: string) => actionsRef.current.signUpWithEmail(email, pass, displayName),
    sendPasswordReset: (email: string) => actionsRef.current.sendPasswordReset(email),
    signInAsGuest: () => actionsRef.current.signInAsGuest(),
    signOut: () => actionsRef.current.signOut(),
  }), []);

  const contextValue = React.useMemo<AuthContextValue>(() => ({
    user,
    isLocalWorkspace,
    isOfflineSession,
    ...stableActions,
    loading,
    authError,
    isPINVerified,
    verifiedPINHash,
    verifyPINForSession,
    clearPINVerification,
  }), [user, isLocalWorkspace, isOfflineSession, stableActions, loading, authError, isPINVerified, verifiedPINHash, verifyPINForSession, clearPINVerification]);

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

