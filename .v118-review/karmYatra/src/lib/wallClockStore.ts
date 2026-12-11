// Shared wall-clock store behind `useWallClock`.
//
// Why this file exists: the old hook changed its stored time *while rendering* whenever
// nothing was subscribed. Two components reading such a clock then changed each other's
// snapshot on every render, and React stopped with "Maximum update depth exceeded"
// (minified React error #185).
//
// The rules below prevent that:
// - A read only changes the cached value when the time bucket changes. Reads inside the
//   same bucket always return the same number, so nested renders cannot disagree.
// - Timers and document listeners exist only while there are subscribers.
// - Values are bucket boundaries (`origin + n * resolution`), so countdowns and elapsed
//   times land on exact multiples of the resolution.

/** Start of the bucket that contains `now`. `offset` is the boundary phase in ms. */
export function bucketIndex(now: number, resolutionMs: number, offset: number): number {
  return Math.floor((now - offset) / resolutionMs);
}

/** Timestamp of the first instant of bucket `index`. */
export function bucketStart(index: number, resolutionMs: number, offset: number): number {
  return index * resolutionMs + offset;
}

/** Milliseconds from `now` until the next bucket boundary. Always greater than 0. */
export function msUntilNextBucket(now: number, resolutionMs: number, offset: number): number {
  return bucketStart(bucketIndex(now, resolutionMs, offset) + 1, resolutionMs, offset) - now;
}

export interface WallClock {
  readonly resolutionMs: number;
  readonly offset: number;
  /** Components currently subscribed to this clock. */
  readonly listeners: Set<() => void>;
  /** Bucket index of the cached value. */
  bucket: number;
  /** Cached snapshot: the bucket start that `bucket` represents. */
  value: number;
  /** Pending tick timer. Undefined when nobody is subscribed or the page is hidden. */
  timer?: ReturnType<typeof setTimeout>;
  /** Visibility listener, attached only while subscribed. */
  onVisibilityChange?: () => void;
}

const MAX_IDLE_CLOCKS = 64;
const clocks = new Map<string, WallClock>();

/** Return the shared clock for one resolution and boundary phase, creating it when needed. */
export function getWallClock(resolutionMs: number, origin = 0): WallClock {
  // Normalise the phase so that origins differing by a multiple of resolution share one clock.
  const offset = ((origin % resolutionMs) + resolutionMs) % resolutionMs;
  const key = `${resolutionMs}:${offset}`;
  const existing = clocks.get(key);
  if (existing) return existing;

  // Forget idle clocks so origins such as session start times cannot grow the map forever.
  if (clocks.size >= MAX_IDLE_CLOCKS) {
    for (const [idleKey, idle] of clocks) {
      if (idle.listeners.size === 0) clocks.delete(idleKey);
    }
  }

  const bucket = bucketIndex(Date.now(), resolutionMs, offset);
  const clock: WallClock = {
    resolutionMs,
    offset,
    listeners: new Set(),
    bucket,
    value: bucketStart(bucket, resolutionMs, offset),
  };
  clocks.set(key, clock);
  return clock;
}

/**
 * Snapshot read used by `useSyncExternalStore`. It may refresh the cache, but only when the
 * bucket has moved on, so repeated reads during one render always agree.
 */
export function readWallClock(clock: WallClock, now: number = Date.now()): number {
  const bucket = bucketIndex(now, clock.resolutionMs, clock.offset);
  if (bucket !== clock.bucket) {
    clock.bucket = bucket;
    clock.value = bucketStart(bucket, clock.resolutionMs, clock.offset);
  }
  return clock.value;
}

/** Run one tick: notify subscribers, then schedule the next boundary. Hidden pages wait. */
function tick(clock: WallClock): void {
  clock.timer = undefined;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  // Notifying only asks React to compare snapshots; components rerender only if the bucket changed.
  clock.listeners.forEach((notify) => notify());
  if (clock.listeners.size === 0) return;
  if (clock.timer !== undefined) clearTimeout(clock.timer);
  clock.timer = setTimeout(() => tick(clock), msUntilNextBucket(Date.now(), clock.resolutionMs, clock.offset));
}

function stop(clock: WallClock): void {
  if (clock.timer !== undefined) clearTimeout(clock.timer);
  clock.timer = undefined;
  if (clock.onVisibilityChange && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', clock.onVisibilityChange);
  }
  clock.onVisibilityChange = undefined;
}

/**
 * Subscribe a listener. The first subscriber starts the timer; the last unsubscribe stops it.
 * Returns the unsubscribe function that `useSyncExternalStore` expects.
 */
export function subscribeWallClock(clock: WallClock, listener: () => void): () => void {
  clock.listeners.add(listener);
  if (clock.listeners.size === 1) {
    if (typeof document !== 'undefined') {
      // When the page becomes visible again, catch up at once instead of waiting for the next boundary.
      clock.onVisibilityChange = () => {
        if (clock.timer !== undefined) clearTimeout(clock.timer);
        clock.timer = undefined;
        tick(clock);
      };
      document.addEventListener('visibilitychange', clock.onVisibilityChange);
    }
    tick(clock);
  }
  return () => {
    clock.listeners.delete(listener);
    if (clock.listeners.size === 0) stop(clock);
  };
}
