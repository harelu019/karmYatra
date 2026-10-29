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

function waitForControllerChange(timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      navigator.serviceWorker.removeEventListener("controllerchange", finish);
      resolve();
    };
    const timeout = window.setTimeout(finish, timeoutMs);
    navigator.serviceWorker.addEventListener("controllerchange", finish, { once: true });
  });
}

async function activateLatestServiceWorker(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration().catch(() => undefined);
  if (!registration) return;

  // Ask the browser to check now instead of waiting for its normal update cadence.
  await Promise.race([
    registration.update().catch(() => undefined),
    new Promise<void>((resolve) => window.setTimeout(resolve, 3_000)),
  ]);

  if (!registration.waiting) return;
  const controllerChange = waitForControllerChange(3_000);
  registration.waiting.postMessage({ type: "SKIP_WAITING" });
  await controllerChange;
}

/**
 * Recover a web tab whose HTML and content-hashed chunks came from different
 * deployments. Vite emits `vite:preloadError` before React receives the lazy
 * import rejection. A single guarded reload moves the whole tab to one build.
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

    // Prevent this known deployment-skew failure from also reaching React's
    // error boundary while recovery is in progress. A second failure inside
    // the cooldown is allowed through so the user always gets a recovery UI.
    event.preventDefault();
    rememberAttempt(now);
    void activateLatestServiceWorker().finally(() => window.location.reload());
  };

  window.addEventListener("vite:preloadError", onPreloadError);
  return () => window.removeEventListener("vite:preloadError", onPreloadError);
}
