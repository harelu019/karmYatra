import type * as cloud from 'firebase/firestore';
import { mergeLocalValues, updateLocalFields, type LocalTransform } from './storage/localValues';

export const CLOUD_SYNC_DEBOUNCE_MS = 10_000;

export type BufferedCloudOp =
  | { kind: 'set'; ref: cloud.DocumentReference; data: Record<string, unknown>; options?: cloud.SetOptions }
  | { kind: 'update'; ref: cloud.DocumentReference; fields: Array<[string[], unknown]> }
  | { kind: 'delete'; ref: cloud.DocumentReference };

export interface BufferedOverlayEntry {
  exists: boolean;
  data?: Record<string, unknown>;
}

export interface BufferedSyncHealth {
  bufferedWrites: number;
  nextSyncAt: number | null;
}

export interface CloudWriteBufferDeps {
  debounceMs?: number;
  decodeTransform: (value: unknown) => LocalTransform | undefined;
  commitOps: (ops: BufferedCloudOp[]) => Promise<void>;
  onHealthChange?: (health: BufferedSyncHealth) => void;
  onOverlayChange?: (paths: string[]) => void;
}

function isPlainRecord(value: unknown, decodeTransform: (v: unknown) => LocalTransform | undefined): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (decodeTransform(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasArrayTransform(value: unknown, decodeTransform: (v: unknown) => LocalTransform | undefined): boolean {
  const transform = decodeTransform(value);
  if (transform && (transform.kind === 'union' || transform.kind === 'remove')) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (transform) return false;
  return Object.values(value).some((nested) => hasArrayTransform(nested, decodeTransform));
}

function mergeSetPayloads(
  previous: Record<string, unknown>,
  next: Record<string, unknown>,
  decodeTransform: (v: unknown) => LocalTransform | undefined,
): Record<string, unknown> | null {
  if (hasArrayTransform(previous, decodeTransform) || hasArrayTransform(next, decodeTransform)) {
    return null;
  }
  const merged: Record<string, unknown> = { ...previous };
  for (const [key, nextVal] of Object.entries(next)) {
    const prevVal = merged[key];
    if (isPlainRecord(prevVal, decodeTransform) && isPlainRecord(nextVal, decodeTransform)) {
      const child = mergeSetPayloads(prevVal, nextVal, decodeTransform);
      if (!child) return null;
      merged[key] = child;
    } else {
      merged[key] = nextVal;
    }
  }
  return merged;
}

function coalescePathOps(
  existing: BufferedCloudOp[],
  next: BufferedCloudOp,
  decodeTransform: (v: unknown) => LocalTransform | undefined,
): BufferedCloudOp[] {
  if (next.kind === 'delete') return [next];
  const isMerge = next.kind === 'set' && Boolean(next.options && 'merge' in next.options && next.options.merge);
  if (next.kind === 'set' && !isMerge) return [next];

  if (existing.length === 1) {
    const prev = existing[0];
    if (prev.kind === 'set' && next.kind === 'set' && isMerge) {
      const merged = mergeSetPayloads(prev.data, next.data, decodeTransform);
      if (merged) {
        return [{ ...prev, ref: next.ref, data: merged }];
      }
    }
    if (prev.kind === 'update' && next.kind === 'update') {
      const hasPrevArray = prev.fields.some(([, val]) => hasArrayTransform(val, decodeTransform));
      const hasNextArray = next.fields.some(([, val]) => hasArrayTransform(val, decodeTransform));
      if (!hasPrevArray && !hasNextArray) {
        const combined = new Map<string, [string[], unknown]>();
        for (const [segs, val] of prev.fields) combined.set(segs.join('\u0000'), [segs, val]);
        for (const [segs, val] of next.fields) combined.set(segs.join('\u0000'), [segs, val]);
        return [{ kind: 'update', ref: next.ref, fields: [...combined.values()] }];
      }
    }
  }
  return [...existing, next];
}

export function createCloudWriteBuffer(deps: CloudWriteBufferDeps) {
  const debounceMs = deps.debounceMs ?? CLOUD_SYNC_DEBOUNCE_MS;
  const bufferedOps = new Map<string, BufferedCloudOp[]>();
  const overlay = new Map<string, BufferedOverlayEntry>();
  const lastKnownDocs = new Map<string, Record<string, unknown>>();
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let nextSyncAt: number | null = null;
  let activeFlush: Promise<{ flushed: number; failed: number }> | null = null;

  const notifyHealth = () => {
    deps.onHealthChange?.({
      bufferedWrites: bufferedOps.size,
      nextSyncAt,
    });
  };

  const applyOpToOverlay = (op: BufferedCloudOp) => {
    const path = op.ref.path;
    const baseEntry = overlay.get(path);
    const base = baseEntry ? (baseEntry.exists ? baseEntry.data : undefined) : lastKnownDocs.get(path);
    if (op.kind === 'delete') {
      overlay.set(path, { exists: false });
      return;
    }
    if (op.kind === 'update') {
      const updated = updateLocalFields(base ?? {}, op.fields, deps.decodeTransform);
      overlay.set(path, { exists: true, data: updated });
      return;
    }
    const isMerge = Boolean(op.options && 'merge' in op.options && op.options.merge);
    const nextData = mergeLocalValues(isMerge ? base ?? {} : {}, op.data, deps.decodeTransform, true);
    overlay.set(path, { exists: true, data: nextData });
  };

  const clearTimer = () => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    nextSyncAt = null;
  };

  const scheduleFlush = () => {
    clearTimer();
    nextSyncAt = Date.now() + debounceMs;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      nextSyncAt = null;
      notifyHealth();
      void flush().catch(() => {});
    }, debounceMs);
  };

  const enqueue = (ops: BufferedCloudOp[]) => {
    if (!ops.length) return;
    const touchedPaths: string[] = [];
    for (const op of ops) {
      const path = op.ref.path;
      const existing = bufferedOps.get(path) ?? [];
      bufferedOps.set(path, coalescePathOps(existing, op, deps.decodeTransform));
      applyOpToOverlay(op);
      touchedPaths.push(path);
    }
    scheduleFlush();
    notifyHealth();
    deps.onOverlayChange?.(touchedPaths);
  };

  const flush = async (): Promise<{ flushed: number; failed: number }> => {
    clearTimer();
    if (activeFlush) {
      const prior = await activeFlush;
      if (bufferedOps.size === 0) return prior;
      const followUp = await flush();
      return { flushed: prior.flushed + followUp.flushed, failed: prior.failed + followUp.failed };
    }
    if (bufferedOps.size === 0) {
      notifyHealth();
      return { flushed: 0, failed: 0 };
    }

    const drained = new Map(bufferedOps);
    bufferedOps.clear();
    notifyHealth();

    const flatOps: BufferedCloudOp[] = [];
    for (const pathOps of drained.values()) flatOps.push(...pathOps);
    const touchedPaths = [...drained.keys()];

    const run = (async () => {
      try {
        await deps.commitOps(flatOps);
        for (const path of touchedPaths) {
          if (!bufferedOps.has(path)) {
            const committed = overlay.get(path);
            if (committed) {
              if (committed.exists && committed.data) lastKnownDocs.set(path, committed.data);
              else lastKnownDocs.delete(path);
            }
            overlay.delete(path);
          }
        }
        deps.onOverlayChange?.(touchedPaths);
        return { flushed: flatOps.length, failed: 0 };
      } catch (error) {
        // Restore uncommitted ops behind any newer edits queued while flushing.
        for (const [path, ops] of drained) {
          const newer = bufferedOps.get(path);
          if (newer) {
            let merged = ops;
            for (const op of newer) merged = coalescePathOps(merged, op, deps.decodeTransform);
            bufferedOps.set(path, merged);
          } else {
            bufferedOps.set(path, ops);
          }
        }
        notifyHealth();
        throw error;
      } finally {
        activeFlush = null;
      }
    })();

    activeFlush = run;
    return run;
  };

  const clear = () => {
    clearTimer();
    bufferedOps.clear();
    overlay.clear();
    notifyHealth();
  };

  return {
    enqueue,
    flush,
    clear,
    getHealth: (): BufferedSyncHealth => ({
      bufferedWrites: bufferedOps.size,
      nextSyncAt,
    }),
    getOverlay: (path: string): BufferedOverlayEntry | undefined => overlay.get(path),
    entriesForCollection: (collectionPath: string): Array<[string, BufferedOverlayEntry]> => {
      const prefix = `${collectionPath}/`;
      const matches: Array<[string, BufferedOverlayEntry]> = [];
      for (const [path, entry] of overlay.entries()) {
        if (path.startsWith(prefix) && path.indexOf('/', prefix.length) === -1) {
          matches.push([path, entry]);
        }
      }
      return matches;
    },
    seedKnownDoc: (path: string, data: Record<string, unknown> | undefined) => {
      if (data === undefined) lastKnownDocs.delete(path);
      else lastKnownDocs.set(path, data);
    },
  };
}
