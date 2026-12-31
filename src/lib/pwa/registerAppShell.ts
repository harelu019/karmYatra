import { activateWaitingWorker } from './activateWaitingWorker';

type AppShellEnvironment = {
  serviceWorker: ServiceWorkerContainer;
  reload: () => void;
};

/** Register without Workbox's cross-tab `controlling` reload listener. Only a
 * click in this tab may reload it; another tab accepting an update cannot. */
export async function registerAppShell(
  onUpdateReady: (restart: () => Promise<void>) => void,
  environment: AppShellEnvironment = {
    serviceWorker: navigator.serviceWorker,
    reload: () => window.location.reload(),
  },
): Promise<ServiceWorkerRegistration> {
  const registration = await environment.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
  let announced: ServiceWorker | null = null;
  const announceUpdate = () => {
    const waiting = registration.waiting;
    if (!waiting || !environment.serviceWorker.controller || announced === waiting) return;
    announced = waiting;
    onUpdateReady(async () => {
      // The update may already have been accepted by another tab. This tab's
      // explicit action is still necessary before loading the active build.
      await activateWaitingWorker(registration, environment.serviceWorker);
      environment.reload();
    });
  };
  const observeInstalling = () => {
    const installing = registration.installing;
    if (!installing) return;
    const onStateChange = () => {
      if (installing.state === 'installed') announceUpdate();
      if (installing.state === 'installed' || installing.state === 'redundant') {
        installing.removeEventListener('statechange', onStateChange);
      }
    };
    installing.addEventListener('statechange', onStateChange);
  };
  registration.addEventListener('updatefound', observeInstalling);
  observeInstalling();
  announceUpdate();
  // A registration can exist even though its first precache failed. Keep the
  // caller's reconnect retry armed until there is an installed shell to use.
  if (!registration.active && !registration.waiting) {
    const installing = registration.installing;
    if (!installing) throw new Error('The offline shell has not installed yet.');
    await new Promise<void>((resolve, reject) => {
      const finish = (error?: Error) => {
        clearTimeout(timeout);
        installing.removeEventListener('statechange', onStateChange);
        if (error) reject(error);
        else resolve();
      };
      const onStateChange = () => {
        if (installing.state === 'activated' || installing.state === 'installed') finish();
        else if (installing.state === 'redundant') finish(new Error('The offline shell could not be installed.'));
      };
      const timeout = setTimeout(() => finish(new Error('The offline shell is still preparing.')), 30_000);
      installing.addEventListener('statechange', onStateChange);
      onStateChange();
    }).catch(error => {
      registration.removeEventListener('updatefound', observeInstalling);
      throw error;
    });
  }
  return registration;
}
