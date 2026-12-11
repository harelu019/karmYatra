export const ZEN_BLACKOUT_INACTIVITY_MS = 10_000;

export const ZEN_BLACKOUT_ACTIVITY_EVENTS = [
  'pointerdown',
  'pointermove',
  'keydown',
  'touchstart',
  'touchmove',
] as const;

export function installZenBlackoutActivityListeners(
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
  visibilityTarget: Pick<Document, 'visibilityState'>,
  reset: () => void,
): () => void {
  const handleActivity = () => reset();
  const handleVisibility = () => {
    if (visibilityTarget.visibilityState === 'visible') reset();
  };

  for (const eventName of ZEN_BLACKOUT_ACTIVITY_EVENTS) {
    target.addEventListener(eventName, handleActivity, true);
  }
  target.addEventListener('visibilitychange', handleVisibility, true);

  return () => {
    for (const eventName of ZEN_BLACKOUT_ACTIVITY_EVENTS) {
      target.removeEventListener(eventName, handleActivity, true);
    }
    target.removeEventListener('visibilitychange', handleVisibility, true);
  };
}
