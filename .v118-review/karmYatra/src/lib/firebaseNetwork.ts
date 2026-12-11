import { disableNetwork, enableNetwork, type Firestore } from 'firebase/firestore';

type NetworkListener = (paused: boolean) => void;

const INITIAL_BACKOFF_MS = 5_000;
const MAX_BACKOFF_MS = 60_000;
const ONLINE_SETTLE_MS = 450;

let firestoreInstance: Firestore | null = null;
let installed = false;
let workspaceEnabled = false;
let networkPaused = false;
let networkRevision = 0;
let backoffMs = INITIAL_BACKOFF_MS;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let transitionQueue: Promise<void> = Promise.resolve();
const listeners = new Set<NetworkListener>();

function notifyListeners() {
  for (const listener of listeners) {
    try { listener(networkPaused); } catch { /* Listener errors must not break network recovery. */ }
  }
}

function clearRetryTimer() {
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function enqueueTransition(work: () => Promise<void>) {
  transitionQueue = transitionQueue.then(work, work);
  return transitionQueue;
}

function extractErrorText(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  if (error instanceof Error) {
    const rawCode = 'code' in error ? (error as unknown as { code?: unknown }).code : undefined;
    const code = typeof rawCode === 'string' ? rawCode : '';
    return `${code} ${error.name} ${error.message}`.trim();
  }
  if (typeof error === 'object') {
    const record = error as Record<string, unknown>;
    return [record.code, record.name, record.message].filter((item) => typeof item === 'string').join(' ');
  }
  return '';
}

export function isFirestoreAuthAssertionError(error: unknown): boolean {
  const text = extractErrorText(error);
  return /INTERNAL ASSERTION FAILED.*0?x?3c6b/i.test(text) && /auth\/network-request-failed/i.test(text);
}

export function isTransientNetworkError(error: unknown): boolean {
  if (!error) return false;
  const code = typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : '';
  if (
    code === 'unavailable' ||
    code === 'auth/network-request-failed' ||
    code === 'deadline-exceeded' ||
    code === 'resource-exhausted'
  ) {
    return true;
  }
  const text = extractErrorText(error);
  return /INTERNAL ASSERTION FAILED.*0?x?3c6b|auth\/network-request-failed|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_QUIC_PROTOCOL_ERROR|network-request-failed|Failed to fetch|client is offline|transport errored/i.test(text);
}

function setPausedState(paused: boolean) {
  if (networkPaused === paused) return;
  networkPaused = paused;
  notifyListeners();
}

export function pauseFirestoreNetwork(reason: 'offline' | 'backoff' = 'offline') {
  const db = firestoreInstance;
  if (!db) return;
  networkRevision += 1;
  clearRetryTimer();
  setPausedState(true);
  void enqueueTransition(async () => {
    try { await disableNetwork(db); } catch { /* Ignore if already offline or terminated. */ }
  });
  if (workspaceEnabled && reason === 'backoff' && typeof navigator !== 'undefined' && navigator.onLine) {
    const delay = backoffMs;
    backoffMs = Math.min(MAX_BACKOFF_MS, backoffMs * 2);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (typeof navigator === 'undefined' || navigator.onLine) {
        resumeFirestoreNetwork();
      }
    }, delay);
  }
}

export function resumeFirestoreNetwork(delayMs = 0) {
  const db = firestoreInstance;
  if (!db || !workspaceEnabled) return;
  clearRetryTimer();
  const revision = ++networkRevision;
  const activate = () => {
    if (!workspaceEnabled || revision !== networkRevision) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      pauseFirestoreNetwork('offline');
      return;
    }
    return enqueueTransition(async () => {
      if (!workspaceEnabled || revision !== networkRevision) return;
      try {
        await enableNetwork(db);
        if (workspaceEnabled && revision === networkRevision) setPausedState(false);
      } catch {
        if (workspaceEnabled && revision === networkRevision) pauseFirestoreNetwork('backoff');
      }
    });
  };
  if (delayMs > 0) {
    retryTimer = setTimeout(() => {
      retryTimer = null;
      activate();
    }, delayMs);
  } else {
    return activate();
  }
}

/** Stop Firestore traffic whenever the selected workspace lacks live account authorization. */
export function setFirestoreWorkspaceEnabled(enabled: boolean): void {
  if (workspaceEnabled === enabled) return;
  workspaceEnabled = enabled;
  if (enabled) void resumeFirestoreNetwork();
  else pauseFirestoreNetwork();
}

export function reportFirestoreNetworkHealthy() {
  backoffMs = INITIAL_BACKOFF_MS;
}

export function reportFirestoreNetworkFailure(error: unknown) {
  if (!workspaceEnabled || !isTransientNetworkError(error)) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    pauseFirestoreNetwork('offline');
    return;
  }
  // If browser reports online but DNS/QUIC/Auth token refresh fails, back off
  // cleanly so Firestore serves from persistentLocalCache instead of spamming.
  if (!networkPaused || retryTimer === null) {
    pauseFirestoreNetwork('backoff');
  }
}

export function getFirestoreNetworkPaused(): boolean {
  return networkPaused;
}

export function subscribeFirestoreNetwork(listener: NetworkListener): () => void {
  listeners.add(listener);
  listener(networkPaused);
  return () => { listeners.delete(listener); };
}

/**
 * Coordinates Firestore online/offline state with browser connectivity and guards
 * against Firebase SDK v12's unhandled 0x3c6b assertion when Auth token refresh
 * fails mid-request during DNS or Wi-Fi drops.
 */
export function installFirebaseNetworkResilience(db: Firestore) {
  firestoreInstance = db;
  if (installed || typeof window === 'undefined') return;
  installed = true;

  if (!workspaceEnabled || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    pauseFirestoreNetwork('offline');
  }

  window.addEventListener('offline', () => {
    backoffMs = INITIAL_BACKOFF_MS;
    pauseFirestoreNetwork('offline');
  });

  window.addEventListener('online', () => {
    backoffMs = INITIAL_BACKOFF_MS;
    resumeFirestoreNetwork(ONLINE_SETTLE_MS);
  });

  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    if (isFirestoreAuthAssertionError(event.reason)) {
      event.preventDefault();
      reportFirestoreNetworkFailure(event.reason);
    }
  });
}
