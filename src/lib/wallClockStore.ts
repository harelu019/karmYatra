// Shared wall-clock store behind `useWallClock`.
//
// A read only changes the cached value when its time bucket changes. This keeps every
// component on the same snapshot during render and avoids nested render update loops.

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
  // Normalize the phase so origins differing by a multiple of the resolution share one clock.
  const offset = ((origin % resolutionMs) + resolutionMs) % resolutionMs;
  const key = `${resolutionMs}:${offset}`;
  const existing = clocks.get(key);
  if (existing) return existing;

  // Forget idle clocks so session start times cannot grow the map forever.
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

/** Snapshot read used by `useSyncExternalStore`; repeated reads inside a bucket agree. */
export function readWallClock(clock: WallClock, now: number = Date.now()): number {
  const bucket = bucketIndex(now, clock.resolutionMs, clock.offset);
  if (bucket !== clock.bucket) {
    clock.bucket = bucket;
    clock.value = bucketStart(bucket, clock.resolutionMs, clock.offset);
  }
  return clock.value;
}

/** Notify subscribers at the next boundary. Hidden pages wait until visibility returns. */
function tick(clock: WallClock): void {
  clock.timer = undefined;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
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

/** Subscribe a listener; the first starts the timer and the last unsubscribe stops it. */
export function subscribeWallClock(clock: WallClock, listener: () => void): () => void {
  clock.listeners.add(listener);
  if (clock.listeners.size === 1) {
    if (typeof document !== 'undefined') {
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
