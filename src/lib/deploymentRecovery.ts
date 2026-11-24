import { activateWaitingWorker } from './pwa/activateWaitingWorker';

const RECOVERY_ATTEMPT_KEY = "karmyatra:deployment-recovery-attempt";
const RECOVERY_COOLDOWN_MS = 60_000;

type VitePreloadErrorEvent = Event & { payload?: unknown };

export function shouldAttemptDeploymentRecovery({
  isOnline,
  isDesktop,
  lastAttemptAt,
  now,
}: {
  isOnline: boolean;
  isDesktop: boolean;
  lastAttemptAt: number | null;
  now: number;
}): boolean {
  return isOnline && !isDesktop && (lastAttemptAt === null || now - lastAttemptAt >= RECOVERY_COOLDOWN_MS);
}

function readLastAttempt(): number | null {
  try {
    const value = Number(sessionStorage.getItem(RECOVERY_ATTEMPT_KEY));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function rememberAttempt(now: number): void {
  try { sessionStorage.setItem(RECOVERY_ATTEMPT_KEY, String(now)); } catch { /* A reload guard is best-effort. */ }
}

export async function activateLatestServiceWorker(
  serviceWorker: ServiceWorkerContainer | undefined = navigator.serviceWorker,
): Promise<void> {
  if (!serviceWorker) return;
  const registration = await serviceWorker.getRegistration();
  if (!registration) return;

  // An already waiting worker is a complete build and can be used immediately.
  // Otherwise wait for the update check and its precache, rather than reloading
  // the old shell while the new assets are still downloading.
  if (!registration.waiting) {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        registration.update(),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error('The update check timed out. Reconnect and try again.')), 10_000);
        }),
      ]);
    } finally { clearTimeout(timeout); }
    const installing = registration.installing;
    if (installing && !registration.waiting) {
      await new Promise<void>((resolve, reject) => {
        const finish = (error?: Error) => {
          clearTimeout(timeout);
          installing.removeEventListener('statechange', onStateChange);
          error ? reject(error) : resolve();
        };
        const onStateChange = () => {
          if (installing.state === 'installed' || installing.state === 'activated') finish();
          else if (installing.state === 'redundant') finish(new Error('The update could not be installed.'));
        };
        const timeout = setTimeout(() => finish(new Error('The update is still downloading. Try restarting again.')), 30_000);
        installing.addEventListener('statechange', onStateChange);
        onStateChange();
      });
    }
  }
  await activateWaitingWorker(registration, serviceWorker);
}

/**
 * Recover a web tab whose HTML and content-hashed chunks came from different
 * deployments. Vite emits `vite:preloadError` before React receives the lazy
 * import rejection. Offer a guarded, explicit restart onto one complete build.
 */
export function installDeploymentRecovery(): () => void {
  const onPreloadError = (rawEvent: Event) => {
    const event = rawEvent as VitePreloadErrorEvent;
    const now = Date.now();
    const isDesktop = "__TAURI_INTERNALS__" in window;
    if (!shouldAttemptDeploymentRecovery({
      isOnline: navigator.onLine,
      isDesktop,
      lastAttemptAt: readLastAttempt(),
      now,
    })) return;

    // Keep the regular error fallback available, and let the user decide when
    // to restart. A chunk failure must never discard another form's draft or
    // reload a timer merely because a deployment arrived.
    rememberAttempt(now);
    void import('sonner').then(({ toast }) => {
      toast.warning('This screen needs an app update. Save your work before restarting.', {
        id: 'app-update', duration: Infinity,
        action: {
          label: 'Restart to recover',
          onClick: () => { void activateLatestServiceWorker().then(() => window.location.reload()).catch(() => {
            toast.error('The update could not be prepared. Reconnect and try again.');
          }); },
        },
      });
    }).catch(() => {
      // The visible section/startup error fallback still offers manual retry.
    });
  };

  window.addEventListener("vite:preloadError", onPreloadError);
  return () => window.removeEventListener("vite:preloadError", onPreloadError);
}
