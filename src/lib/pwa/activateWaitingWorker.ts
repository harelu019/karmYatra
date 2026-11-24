/** Activate only a complete waiting build, and never report a timed-out switch
 * as success: reloading then would reopen the old shell. */
export async function activateWaitingWorker(
  registration: ServiceWorkerRegistration,
  serviceWorker: ServiceWorkerContainer,
  timeoutMs = 10_000,
): Promise<void> {
  const waiting = registration.waiting;
  if (!waiting) return;
  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timeout);
      serviceWorker.removeEventListener('controllerchange', onControllerChange);
    };
    const onControllerChange = () => { cleanup(); resolve(); };
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error('The update is still preparing. Try restarting again.'));
    }, timeoutMs);
    serviceWorker.addEventListener('controllerchange', onControllerChange);
    try { waiting.postMessage({ type: 'SKIP_WAITING' }); }
    catch (error) { cleanup(); reject(error); }
  });
}
