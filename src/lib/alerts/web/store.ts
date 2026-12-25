import { legacyOccurrenceId } from '../legacyLedger';
import type { AlertInput } from '../model';
/** Durable, installation-local web alert journal. IndexedDB transactions are the
 * authority for claims: BroadcastChannel and Web Locks are only optimizations. */
export type WebAlertStatus = 'planned' | 'armed' | 'active' | 'snoozed' | 'acknowledged' | 'cancelled' | 'expired' | 'quiet-hours' | 'paused';
export type WebChannelResult = 'not-requested' | 'queued' | 'accepted' | 'running' | 'blocked' | 'failed' | 'unknown';
export interface WebAlertRecord {
  input?: AlertInput;
  id: string;
  namespace: string;
  dueAt: number;
  status: WebAlertStatus;
  revision: number;
  updatedAt: number;
  expiresAt?: number;
  parentId?: string;
  rootId?: string;
  bannerAttempts?: number;
  nextBannerAt?: number;
  title?: string;
  body?: string;
  route?: string;
  kind?: string;
  audio?: WebChannelResult;
  banner?: WebChannelResult;
  reason?: string;
  claimedBy?: string;
  leaseUntil?: number;
}
const DB_NAME = 'karmyatra-alerts';
const STORE = 'occurrences';
const META = 'metadata';
const key = (namespace: string, id: string) => `${namespace}\u0000${id}`;
function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
}
function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error ?? new Error('Alert transaction aborted')); });
}
const activeAlertStores = new Set<AlertWebStore>();

/** Close every live AlertWebStore connection so IndexedDB deletion is not blocked during local erase. */
export async function closeAllAlertWebStores(): Promise<void> {
  const stores = Array.from(activeAlertStores);
  activeAlertStores.clear();
  await Promise.all(stores.map((store) => store.close().catch(() => {})));
}

export class AlertWebStore {
  private db: Promise<IDBDatabase>;
  private closed = false;
  constructor(name = DB_NAME, factory: IDBFactory = indexedDB) {
    activeAlertStores.add(this);
    this.db = new Promise((resolve, reject) => {
      const open = factory.open(name, 2);
      open.onupgradeneeded = event => {
        const records = event.oldVersion === 0 ? open.result.createObjectStore(STORE) : open.transaction!.objectStore(STORE);
        if (event.oldVersion === 0) open.result.createObjectStore(META);
        records.createIndex('namespace', 'namespace');
      };
      open.onsuccess = () => {
        open.result.onversionchange = () => {
          this.closed = true;
          activeAlertStores.delete(this);
          open.result.close();
        };
        resolve(open.result);
      };
      open.onerror = () => { activeAlertStores.delete(this); reject(open.error); };
      open.onblocked = () => { activeAlertStores.delete(this); reject(new Error('Alert database upgrade blocked')); };
    });
  }
  async close() {
    if (this.closed) return;
    this.closed = true;
    activeAlertStores.delete(this);
    (await this.db).close();
  }
  async get(namespace: string, id: string): Promise<WebAlertRecord | undefined> {
    const tx = (await this.db).transaction(STORE, 'readonly');
    return request(tx.objectStore(STORE).get(key(namespace, id)));
  }
  async list(namespace: string): Promise<WebAlertRecord[]> {
    const tx = (await this.db).transaction(STORE, 'readonly');
    const all = await request<WebAlertRecord[]>(tx.objectStore(STORE).index('namespace').getAll(namespace));
    return all.sort((a,b) => b.dueAt-a.dueAt);
  }
  /** Revision-fenced upsert cannot resurrect an acknowledged/cancelled event. */
  async put(record: WebAlertRecord): Promise<boolean> {
    const tx = (await this.db).transaction(STORE, 'readwrite'); const store = tx.objectStore(STORE);
    const existing = await request<WebAlertRecord | undefined>(store.get(key(record.namespace, record.id)));
    const terminal = existing && ['acknowledged', 'cancelled', 'expired', 'snoozed'].includes(existing.status);
    const allowed = !existing || (record.revision >= existing.revision && !terminal);
    if (allowed) store.put(record, key(record.namespace, record.id));
    await done(tx); return !!allowed;
  }
  async reconcile(namespace: string, inputs: AlertInput[], now = Date.now(), generation?: number, accepts = (_input: AlertInput) => true): Promise<boolean> {
    const tx = (await this.db).transaction([STORE, META], 'readwrite'); const store = tx.objectStore(STORE);
    const current = (await request<number | undefined>(tx.objectStore(META).get(`generation:${namespace}`))) ?? 0;
    if (generation !== undefined && current !== generation) { await done(tx); throw new Error('Alert namespace was revoked'); }
    const rows = await request<WebAlertRecord[]>(store.index('namespace').getAll(namespace));
    inputs = inputs.filter(accepts);
    const wanted = new Map(inputs.map(input => [input.id, input])); let changed = false;
    const byId = new Map(rows.map(row => [row.id, row]));
    const rootOf = (row: WebAlertRecord): string => {
      if (row.rootId) return row.rootId;
      let current = row; const seen = new Set<string>();
      while (current.parentId && !seen.has(current.id)) { seen.add(current.id); const parent = byId.get(current.parentId); if (!parent) return current.parentId; current = parent; }
      return current.id;
    };
    for (const row of rows) {
      if (!wanted.has(row.id) && !['planned','armed','active'].includes(row.status) && now - row.updatedAt > 90 * 86_400_000) {
        store.delete(key(namespace,row.id)); changed = true; continue;
      }
      if (row.parentId && ['planned','armed','active'].includes(row.status)) {
        const root = rootOf(row);
        const source = wanted.get(root) ?? inputs.find(input => legacyOccurrenceId(input.id) === root);
        if (source && JSON.stringify(source) !== JSON.stringify(row.input)) {
          row.input = source; row.expiresAt = row.dueAt + source.expiresAt - source.fireAt;
          store.put(row,key(namespace,row.id)); changed = true;
        }
        if (!source) {
          row.status = 'cancelled'; row.updatedAt = now; delete row.claimedBy; delete row.leaseUntil; store.put(row, key(namespace,row.id)); changed = true; continue;
        }
      }
      if (!row.parentId && !wanted.has(row.id) && ['planned','armed','active'].includes(row.status)) {
        row.status = 'cancelled'; row.updatedAt = now; delete row.claimedBy; delete row.leaseUntil; store.put(row, key(namespace, row.id)); changed = true;
      }
      if (!row.input && row.parentId && row.status === 'armed') {
        const source = wanted.get(row.parentId) ?? inputs.find(input => legacyOccurrenceId(input.id) === row.parentId); if (source) { row.input = source; store.put(row, key(namespace,row.id)); changed = true; }
      }
    }
    for (const input of inputs) {
      let old = byId.get(input.id);
      const legacy = legacyOccurrenceId(input.id); const prior = legacy !== input.id && rows.find(row => row.id === legacy && row.status === 'acknowledged' && Math.abs(row.dueAt - input.fireAt) < 1000);
      if (!old && prior) { old = { ...prior, id: input.id, input }; store.put(old, key(namespace,input.id)); changed = true; }
      // A newly enabled source can enumerate old civil dates. Only report a miss
      // for an occurrence the installation actually armed, or a timer with a live source.
      if (!old && input.expiresAt <= now && (input.category === 'routine' || input.category === 'task' || input.category === 'calendar')) continue;
      if (old?.status === 'active' && JSON.stringify(old.input) !== JSON.stringify(input)) { old.input = input; old.updatedAt = now; store.put(old,key(namespace,input.id)); changed = true; continue; }
      if (old && !['planned','armed','cancelled','paused','quiet-hours'].includes(old.status)) continue;
      if (old && ['cancelled','paused','quiet-hours'].includes(old.status) && input.fireAt <= now) continue;
      const next: WebAlertRecord = { id: input.id, namespace, input, dueAt: input.fireAt, expiresAt: input.expiresAt, revision: 0, status: 'armed', updatedAt: now, audio: 'not-requested', banner: 'not-requested' };
      if (!old || JSON.stringify(old.input) !== JSON.stringify(input) || old.status !== 'armed') { store.put(next, key(namespace,input.id)); changed = true; }
    }
    await done(tx); return changed;
  }
  /** Atomic compare-and-set; another tab can recover after a lease expires. */
  async claim(namespace: string, id: string, owner: string, leaseMs = 15000, now = Date.now(), generation?: number): Promise<WebAlertRecord | null> {
    const tx = (await this.db).transaction([STORE, META], 'readwrite'); const store = tx.objectStore(STORE);
    const current = (await request<number | undefined>(tx.objectStore(META).get(`generation:${namespace}`))) ?? 0;
    if (generation !== undefined && current !== generation) { await done(tx); return null; }
    const record = await request<WebAlertRecord | undefined>(store.get(key(namespace, id)));
    const eligible = record && ['planned', 'armed', 'active'].includes(record.status) && record.dueAt <= now && (record.status === 'active' || !record.expiresAt || record.expiresAt > now) && (!record.claimedBy || record.claimedBy === owner || (record.leaseUntil ?? 0) <= now);
    if (eligible && record) {
      if (record.status !== 'active' && record.input) {
        record.audio = record.input.soundMode !== 'silent' && record.input.soundVolume > 0 ? 'queued' : 'not-requested';
        record.banner = record.input.systemNotification ? 'queued' : 'not-requested';
      }
      record.claimedBy = owner; record.leaseUntil = now + leaseMs; record.status = 'active'; record.updatedAt = now; store.put(record, key(namespace, id)); }
    await done(tx); return eligible && record ? record : null;
  }
  async expireIfDue(namespace: string, id: string, now: number, generation: number): Promise<boolean> {
    const tx = (await this.db).transaction([STORE, META], 'readwrite'); const store = tx.objectStore(STORE);
    const current = (await request<number | undefined>(tx.objectStore(META).get(`generation:${namespace}`))) ?? 0;
    const record = await request<WebAlertRecord | undefined>(store.get(key(namespace,id)));
    const expired = current === generation && !!record && ['planned','armed'].includes(record.status) && !!record.expiresAt && record.expiresAt <= now;
    if (expired && record) { record.status = 'expired'; record.updatedAt = now; delete record.claimedBy; delete record.leaseUntil; store.put(record,key(namespace,id)); }
    await done(tx); return expired;
  }
  async renew(namespace: string, id: string, owner: string, leaseMs = 15000, now = Date.now()): Promise<boolean> {
    return this.modify(namespace, id, record => {
      if (record.claimedBy !== owner || record.status !== 'active' || (record.leaseUntil ?? 0) <= now) return false;
      record.leaseUntil = now + leaseMs; return true;
    });
  }
  async release(namespace: string, id: string, owner: string): Promise<boolean> {
    return this.modify(namespace, id, record => { if (record.claimedBy !== owner) return false; delete record.claimedBy; delete record.leaseUntil; return true; });
  }
  async acknowledge(namespace: string, id: string, now = Date.now()): Promise<boolean> {
    return this.modify(namespace, id, record => { if (record.status === 'acknowledged') return true; if (['cancelled','snoozed'].includes(record.status)) return false; record.status = 'acknowledged'; record.updatedAt = now; delete record.claimedBy; delete record.leaseUntil; return true; });
  }
  async snooze(namespace: string, id: string, dueAt: number, now = Date.now(), accepts = (_input: AlertInput) => true): Promise<WebAlertRecord | null> {
    if (!Number.isFinite(dueAt) || dueAt <= now) return null;
    const tx = (await this.db).transaction(STORE, 'readwrite'); const store = tx.objectStore(STORE);
    const old = await request<WebAlertRecord | undefined>(store.get(key(namespace, id)));
    let next: WebAlertRecord | null = null;
    if (old && (!old.input || accepts(old.input)) && !['snoozed','acknowledged','cancelled','expired'].includes(old.status)) {
      next = { ...old, id: `${id}:snooze:${now}:${Math.random().toString(36).slice(2)}`, parentId: id, rootId: old.rootId ?? old.parentId ?? id, dueAt, status: 'armed', updatedAt: now, claimedBy: undefined, leaseUntil: undefined, audio: 'not-requested', banner: 'not-requested', nextBannerAt: undefined, bannerAttempts: 0, expiresAt: dueAt + (old.input ? old.input.expiresAt - old.input.fireAt : 300_000) };
      old.status = 'snoozed'; old.updatedAt = now; delete old.claimedBy; delete old.leaseUntil;
      store.put(old, key(namespace,id)); store.put(next, key(namespace,next.id));
    }
    await done(tx); return next;
  }
  async updateChannels(namespace: string, id: string, owner: string, patch: Pick<WebAlertRecord, 'audio' | 'banner' | 'reason' | 'bannerAttempts' | 'nextBannerAt'>, now = Date.now()): Promise<boolean> {
    return this.modify(namespace, id, record => { if (record.status !== 'active' || record.claimedBy !== owner || (record.leaseUntil ?? 0) <= now) return false; Object.assign(record, patch, { updatedAt: now }); return true; });
  }
  private async modify(namespace: string, id: string, change: (record: WebAlertRecord) => boolean): Promise<boolean> {
    const tx = (await this.db).transaction(STORE, 'readwrite'); const store = tx.objectStore(STORE);
    const record = await request<WebAlertRecord | undefined>(store.get(key(namespace,id))); const changed = !!record && change(record);
    if (changed && record) store.put(record, key(namespace,id)); await done(tx); return changed;
  }
  async cancel(namespace: string, id: string, status: 'cancelled' | 'expired' | 'quiet-hours' | 'paused' = 'cancelled', now = Date.now()): Promise<boolean> {
    return this.modify(namespace, id, record => { if (!['planned','armed','active'].includes(record.status)) return false; record.status = status; record.updatedAt = now; delete record.claimedBy; delete record.leaseUntil; return true; });
  }
  async owner(namespace: string, owner: string, leaseMs: number, now = Date.now(), generation?: number): Promise<boolean> {
    const tx = (await this.db).transaction(META, 'readwrite'); const store = tx.objectStore(META); const k = `owner:${namespace}`;
    const current = (await request<number | undefined>(store.get(`generation:${namespace}`))) ?? 0;
    if (generation !== undefined && current !== generation) { await done(tx); return false; }
    const lease = await request<{ owner: string; until: number } | undefined>(store.get(k));
    const allowed = !lease || lease.owner === owner || lease.until <= now;
    if (allowed) store.put({ owner, until: now + leaseMs }, k);
    await done(tx); return allowed;
  }
  async releaseOwner(namespace: string, owner: string): Promise<void> {
    const tx = (await this.db).transaction(META, 'readwrite'); const store = tx.objectStore(META); const k = `owner:${namespace}`;
    const lease = await request<{ owner: string } | undefined>(store.get(k)); if (lease?.owner === owner) store.delete(k); await done(tx);
  }
  async generation(namespace: string): Promise<number> {
    const tx = (await this.db).transaction(META, 'readonly'); return (await request<number | undefined>(tx.objectStore(META).get(`generation:${namespace}`))) ?? 0;
  }
  async revoke(namespace: string, now = Date.now()): Promise<void> {
    const tx = (await this.db).transaction([STORE, META], 'readwrite'); const store = tx.objectStore(STORE); const meta = tx.objectStore(META);
    const k = `generation:${namespace}`; const generation = (await request<number | undefined>(meta.get(k))) ?? 0;
    for (const row of await request<WebAlertRecord[]>(store.index('namespace').getAll(namespace))) {
      if (row.namespace === namespace && ['planned','armed','active'].includes(row.status)) { row.status = 'cancelled'; row.updatedAt = now; delete row.claimedBy; delete row.leaseUntil; store.put(row,key(namespace,row.id)); }
    }
    meta.put(generation + 1, k); meta.delete(`owner:${namespace}`); await done(tx);
  }
  /** Old delivered IDs are terminal; saved snoozes become new occurrences. */
  async migrateLegacy(namespace: string, entries: Record<string, { alertJournal?: number; status?: string; fireAt?: number; updatedAt?: number; title?: string; body?: string; route?: string; kind?: string; snoozedUntil?: number }>, now = Date.now()): Promise<void> {
    const tx = (await this.db).transaction([STORE, META], 'readwrite'); const records = tx.objectStore(STORE); const meta = tx.objectStore(META);
    const marker = `legacy-v1:${namespace}`;
    if (!(await request(meta.get(marker)))) {
      for (const [id, old] of Object.entries(entries)) {
        if (!old || old.alertJournal === 2) continue;
        if (old.status !== 'delivered' && old.status !== 'snoozed') continue;
        if (await request(records.get(key(namespace,id)))) continue;
        const record: WebAlertRecord = { id, namespace, dueAt: old.fireAt ?? now, revision: 0, updatedAt: old.updatedAt ?? now, status: old.status === 'delivered' ? 'acknowledged' : 'snoozed', title: old.title, body: old.body, route: old.route, kind: old.kind };
        records.put(record, key(namespace,id));
        const until = old.snoozedUntil ?? old.fireAt;
        if (old.status === 'snoozed' && until && until > now) { const next = { ...record, id: `${id}:snooze:legacy`, parentId: id, status: 'armed' as const, dueAt: until }; records.put(next, key(namespace,next.id)); }
      }
      meta.put(true, marker);
    }
    await done(tx);
  }
}
