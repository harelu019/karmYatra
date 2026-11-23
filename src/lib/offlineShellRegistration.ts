/** Retry a failed shell fetch after network changes. Each attempt must create a
 * fresh Workbox registration: a failed Workbox instance keeps its rejected promise. */
export function installOfflineShellRegistration(
  register: () => Promise<unknown>,
  environment: { events: EventTarget; online: () => boolean; warn: (error: unknown) => void } = {
    events: window,
    online: () => navigator.onLine,
    warn: error => console.warn('[karmyatra.] Offline shell is unavailable; registration will retry when the connection returns.', error),
  },
): () => void {
  let attempts = 0;
  let inFlight = false;
  let stopped = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    stopped = true;
    clearTimeout(timeout);
    environment.events.removeEventListener('online', onOnline);
  };
  const attempt = async () => {
    if (stopped || inFlight || !environment.online()) return;
    inFlight = true;
    attempts += 1;
    try {
      await register();
      stop();
    } catch (error) {
      if (stopped) return;
      if (attempts < 3) timeout = setTimeout(() => { void attempt(); }, 1500 * 2 ** (attempts - 1));
      else environment.warn(error);
    } finally {
      inFlight = false;
    }
  };
  function onOnline() {
    if (stopped || inFlight) return;
    clearTimeout(timeout);
    attempts = 0;
    void attempt();
  }
  environment.events.addEventListener('online', onOnline);
  void attempt();
  return stop;
}
