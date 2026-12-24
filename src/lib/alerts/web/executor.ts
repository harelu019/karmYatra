import type { AlertExecutor, AlertInput, AlertRow } from '../model';
import { quietHoursEnd } from '@/utils/taskReminders';
import { getAppNotificationPermission, sendAppNotification, type AppNotificationOptions } from '@/lib/platform/notifications';
import { replaceWebNotificationAlarms } from '@/lib/platform/notificationAlarms';
import { AlertWebStore, type WebAlertRecord } from './store';
import { webAlertAudio } from './audio';

const LEASE = 8000;
const GRACE = 5 * 60_000;
const RETRY_DELAYS = [1000, 3000, 10000];
type BannerResult = 'accepted' | 'blocked' | 'failed';
interface WebExecutorDependencies {
  store?: AlertWebStore;
  audio?: typeof webAlertAudio;
  sendBanner?: (options: AppNotificationOptions) => Promise<BannerResult>;
  now?: () => number;
  accepts?: (input: AlertInput) => boolean;
}
async function submitBanner(options: AppNotificationOptions): Promise<BannerResult> {
  if (await getAppNotificationPermission() !== 'granted') return 'blocked';
  try { return await sendAppNotification(options) ? 'accepted' : 'failed'; } catch { return 'failed'; }
}

async function withBannerTimeout(request: Promise<BannerResult>): Promise<BannerResult | 'unknown'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([request, new Promise<'unknown'>(resolve => { timer = setTimeout(() => resolve('unknown'), 5000); })]); }
  finally { if (timer) clearTimeout(timer); }
}
export class WebAlertExecutor implements AlertExecutor {
  private store: AlertWebStore;
  private audio: typeof webAlertAudio;
  private sendBanner: (options: AppNotificationOptions) => Promise<BannerResult>;
  private now: () => number;
  private accepts: (input: AlertInput) => boolean;
  private epoch = 0;
  private generation = 0;
  private revoked = false;
  private chimeId: string | null = null;
  private chimeUntil = 0;
  private yieldUntil = 0;
  private owner = `${Date.now()}:${Math.random().toString(36).slice(2)}`;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private channel: BroadcastChannel | null = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('karmyatra-alerts');
  private disposed = false;
  private busy = false;
  private wakePending = false;
  private playing = new Set<string>();
  private initialized: Promise<void>;
  private reconciled = false;
  constructor(private namespace: string, private onChange: () => void, private onError: (error: unknown) => void, dependencies: WebExecutorDependencies = {}) {
    this.store = dependencies.store ?? new AlertWebStore(); this.audio = dependencies.audio ?? webAlertAudio;
    this.sendBanner = dependencies.sendBanner ?? submitBanner; this.now = dependencies.now ?? Date.now;
    this.accepts = dependencies.accepts ?? (() => true);
    this.channel?.addEventListener('message', this.changed);
    if (typeof window !== 'undefined') { window.addEventListener('pagehide', this.pageHide); window.addEventListener('pageshow', this.pageShow); document.addEventListener('freeze', this.pageHide); document.addEventListener('resume', this.pageShow); window.addEventListener('karmyatra:alarms-due', this.wake); document.addEventListener('visibilitychange', this.visibility); }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') this.yieldUntil = this.now() + 200;
    const store = this.store;
    this.initialized = (async () => { this.generation = await store.generation(this.namespace); await this.migrate(); })();
  }
  private wake = () => { if (this.busy) this.wakePending = true; else void this.tick(); };
  private changed = () => { if (!this.disposed) { this.onChange(); void this.syncPlayback().catch(this.onError); this.wake(); } };
  private notify() { if (!this.disposed) { this.onChange(); this.channel?.postMessage('changed'); } }
  private async migrate() {
    try {
      const raw = localStorage.getItem(`karmyatra:notification-schedule:v1:${this.namespace || 'device'}`);
      const value = raw ? JSON.parse(raw) : null;
      if (value?.version === 1 && value.entries && typeof value.entries === 'object') await this.store.migrateLegacy(this.namespace, value.entries);
    } catch (error) { this.onError(error); }
  }
  async reconcile(alarms: AlertInput[]): Promise<void> {
    await this.initialized;
    if (this.disposed || this.revoked) return;
    const changed = await this.store.reconcile(this.namespace, alarms, this.now(), this.generation, this.accepts);
    this.reconciled = true; if (changed) { await this.syncPlayback(); this.notify(); } this.wake();
  }
  async read(): Promise<AlertRow[]> {
    await this.initialized;
    return (await this.store.list(this.namespace)).filter(r => r.input).map(r => ({ ...r.input!, id: r.id, fireAt: r.dueAt, expiresAt: r.expiresAt ?? r.input!.expiresAt, status: r.status === 'planned' ? 'armed' : r.status, updatedAt: r.updatedAt, audio: r.audio ?? 'not-requested', banner: r.banner ?? 'not-requested', parentId: r.parentId }));
  }
  async acknowledge(id: string): Promise<void> { await this.store.acknowledge(this.namespace, id, this.now()); const wasPlaying = this.playing.delete(id); if (this.chimeId === id) { this.chimeId = null; this.audio.stop(); } else if (wasPlaying && !this.playing.size) this.audio.stop(); await this.syncPlayback(); this.notify(); }
  async snooze(id: string, minutes: number): Promise<void> {
    if (!Number.isFinite(minutes) || minutes <= 0) return;
    const now = this.now();
    await this.store.snooze(this.namespace, id, now + minutes * 60_000, now, this.accepts);
    const wasPlaying = this.playing.delete(id); if (this.chimeId === id) { this.chimeId = null; this.audio.stop(); } else if (wasPlaying && !this.playing.size) this.audio.stop(); await this.syncPlayback(); this.notify(); void this.tick();
  }
  private blockedReason(input: AlertInput): 'paused' | 'quiet-hours' | null {
    if (input.paused) return 'paused';
    return input.quietHours && quietHoursEnd(this.now(), input.quietHours.start, input.quietHours.end) !== null ? 'quiet-hours' : null;
  }
  private async syncPlayback() {
    if (!this.playing.size && !this.chimeId) return;
    const records = await this.store.list(this.namespace);
    if (this.chimeId) {
      const active = records.some(r => r.id === this.chimeId && r.status === 'active' && r.claimedBy === this.owner && r.input?.soundMode === 'chime' && this.accepts(r.input) && r.input.soundVolume > 0 && !this.blockedReason(r.input));
      if (!active) { this.chimeId = null; this.audio.stop(); }
      else if (this.chimeUntil <= this.now()) this.chimeId = null;
    }
    const wasPlaying = this.playing.size > 0;
    for (const id of this.playing) if (!records.some(r => r.id === id && r.status === 'active' && r.claimedBy === this.owner && r.input?.soundMode === 'alarm' && this.accepts(r.input) && r.input.soundVolume > 0 && !this.blockedReason(r.input))) this.playing.delete(id);
    if (wasPlaying && !this.playing.size) this.audio.stop();
  }
  private pageHide = () => { this.yieldUntil = Infinity; void this.yieldOwner(); };
  private pageShow = () => { this.yieldUntil = 0; this.wake(); };
  private visibility = () => { if (document.visibilityState === 'hidden') { this.yieldUntil = this.now() + 200; void this.yieldOwner().then(this.wake).catch(this.onError); } else { this.yieldUntil = 0; this.wake(); } };
  private yieldOwner = async () => {
    this.epoch++; this.audio.stop(); this.playing.clear(); this.chimeId = null;
    const rows = await this.store.list(this.namespace);
    await Promise.all(rows.filter(r => r.claimedBy === this.owner).map(r => this.store.release(this.namespace, r.id, this.owner)));
    await this.store.releaseOwner(this.namespace, this.owner); this.notify();
  };
  private isRecordDue(record: WebAlertRecord, now: number): boolean {
    if (!record.input) return false;
    if (record.status === 'armed' || record.status === 'planned') return record.dueAt <= now;
    if (record.status !== 'active') return false;
    if (this.playing.has(record.id) || this.chimeId === record.id) return true;
    const leaseOpen = !record.claimedBy || record.claimedBy === this.owner || (record.leaseUntil ?? 0) <= now;
    if (record.nextBannerAt && record.nextBannerAt <= now && leaseOpen) return true;
    if (record.audio === 'blocked' && this.audio.ready && leaseOpen) return true;
    return record.input.soundMode === 'alarm'
      && (record.audio === 'running' || record.audio === 'queued')
      && record.dueAt <= now
      && leaseOpen;
  }
  private async tick() {
    if (this.disposed || this.revoked || this.busy || !this.reconciled) return; this.busy = true;
    if (this.timer) clearTimeout(this.timer);
    try {
      await this.initialized;
      const now = this.now(); const epoch = this.epoch;
      const records = await this.store.list(this.namespace);
      const due = now >= this.yieldUntil && records.some(record => this.isRecordDue(record, now));
      if (due && await this.store.owner(this.namespace, this.owner, LEASE, now, this.generation)) {
        for (const record of records) {
          if (this.disposed) break;
          if (record.input && !this.accepts(record.input) && ['armed','planned','active'].includes(record.status)) {
            await this.store.cancel(this.namespace, record.id, 'cancelled', now);
            this.notify();
            continue;
          }
          if (record.status === 'active' && (this.playing.has(record.id) || this.chimeId === record.id) && record.input) {
            const reason = this.blockedReason(record.input);
            if (reason) {
              await this.store.cancel(this.namespace, record.id, reason, now);
              this.notify();
              continue;
            }
          }
          if (record.status === 'active' && record.claimedBy === this.owner && this.playing.has(record.id)) { if (await this.store.renew(this.namespace, record.id, this.owner, LEASE, now)) { if (!record.nextBannerAt || record.nextBannerAt > now) continue; } else { this.playing.delete(record.id); this.audio.stop(); } }
          if (!['armed','planned','active'].includes(record.status) || record.dueAt > now || !record.input) continue;
          const retryBanner = record.status === 'active' && !!record.nextBannerAt && record.nextBannerAt <= now;
          if (record.status === 'active' && !retryBanner && !(record.audio === 'blocked' && this.audio.ready) && (record.input.soundMode !== 'alarm' || (record.audio !== 'running' && record.audio !== 'queued'))) continue;
          let input = record.input;
          if (await this.store.expireIfDue(this.namespace, record.id, now, this.generation)) { this.notify(); continue; }
          const claimed = await this.store.claim(this.namespace, record.id, this.owner, LEASE, now, this.generation);
          if (!claimed) continue;
          if (this.disposed || this.revoked || epoch !== this.epoch) { await this.store.release(this.namespace, record.id, this.owner); continue; }
          // Use the transactional claim snapshot, not the earlier list snapshot.
          const latest = await this.store.get(this.namespace, record.id);
          if (!latest || latest.status !== 'active' || latest.claimedBy !== this.owner || this.disposed || this.revoked || epoch !== this.epoch) continue;
          input = latest.input!; if (!input) continue;
          if (!this.accepts(input)) {
            await this.store.cancel(this.namespace, record.id, 'cancelled', this.now());
            this.notify();
            continue;
          }
          const reason = this.blockedReason(input);
          if (reason) {
            await this.store.cancel(this.namespace, record.id, reason, this.now()); this.notify(); continue;
          }
          if (retryBanner && now >= (latest.expiresAt ?? latest.dueAt + GRACE)) {
            await this.store.updateChannels(this.namespace, record.id, this.owner, { nextBannerAt: undefined }, now); continue;
          }
          // A recovered active record has an uncertain prior outcome; avoid replaying a one-shot.
          const recovered = record.status === 'active';
          const alreadyPlaying = this.playing.size > 0;
          const chimePlaying = this.chimeId !== null && this.chimeUntil > now;
          const mode = input.soundMode;
          const audio = retryBanner ? record.audio ?? 'unknown' : recovered && mode !== 'alarm' && record.audio !== 'blocked' ? 'unknown' : mode === 'silent' || input.soundVolume <= 0 ? 'not-requested' : alreadyPlaying || (mode === 'chime' && chimePlaying) ? 'running' : this.audio.start({ mode, preset: input.chimePreset, volume: input.soundVolume, rampSeconds: input.rampSeconds });
          if (audio === 'running' && !alreadyPlaying) {
            if (mode === 'chime' && !chimePlaying) { this.chimeId = record.id; this.chimeUntil = now + 1500; }
            if (mode === 'alarm') this.chimeId = null;
          }
          if (input.soundMode === 'alarm' && audio === 'running') this.playing.add(record.id);
          // Persist audio before an asynchronous banner submission, so a yielding tab
          // can hand off a running loop even if the OS notification is slow.
          if (!(await this.store.updateChannels(this.namespace, record.id, this.owner, { audio, ...(!recovered && input.systemNotification ? { banner: 'queued' as const } : {}) }, this.now())) || this.disposed || epoch !== this.epoch) {
            this.playing.delete(record.id); if (!this.playing.size) this.audio.stop(); continue;
          }
          let banner = record.banner ?? 'not-requested';
          let attempts = record.bannerAttempts ?? 0;
          let nextBannerAt: number | undefined;
          if (input.systemNotification && (!recovered || retryBanner)) {
            try { banner = await withBannerTimeout(this.sendBanner({ id: record.id, title: input.privateBanner ? 'karmyatra. reminder' : input.title, body: input.privateBanner ? 'An alert needs your attention.' : input.body, route: input.route, taskId: input.taskId, priority: input.soundMode === 'alarm' ? 'high' : 'normal', namespace: this.namespace })); }
            catch { banner = 'failed'; }
            attempts++;
            if (banner === 'failed' && attempts <= RETRY_DELAYS.length) {
              const next = this.now() + RETRY_DELAYS[attempts - 1];
              if (next < (record.expiresAt ?? record.dueAt + GRACE)) nextBannerAt = next;
            }
          } else if (recovered && input.systemNotification && (!record.banner || record.banner === 'queued')) banner = 'unknown';
          if (this.disposed || epoch !== this.epoch || !(await this.store.updateChannels(this.namespace, record.id, this.owner, { audio, banner, bannerAttempts: attempts, nextBannerAt }, this.now()))) { this.playing.delete(record.id); if (!this.playing.size) this.audio.stop(); await this.syncPlayback(); }
          if (audio === 'blocked' && !this.playing.size) { await this.store.release(this.namespace, record.id, this.owner); await this.store.releaseOwner(this.namespace, this.owner); }
          this.notify();
        }
        await this.syncPlayback();
      } else if (this.playing.size) { this.playing.clear(); this.audio.stop(); }
    } catch (error) { this.onError(error); }
    finally {
      try {
        if (!this.disposed && !this.revoked && this.reconciled) await this.scheduleWake();
      } catch (error) {
        this.onError(error);
        if (!this.disposed && !this.revoked) this.timer = setTimeout(this.wake, 20000);
      } finally {
        this.busy = false;
        if (this.wakePending && !this.disposed && !this.revoked) {
          this.wakePending = false;
          queueMicrotask(this.wake);
        }
      }
    }
  }
  private async scheduleWake() {
    const rows = await this.store.list(this.namespace);
    if (this.disposed || this.revoked) return;
    const now = this.now();
    const pending = rows.filter(row => (row.status === 'armed' || row.status === 'planned') && row.input && this.accepts(row.input));
    replaceWebNotificationAlarms(pending.filter(row => row.dueAt > now).map(row => ({ id: row.id, fireAt: row.dueAt })));
    const next = Math.min(...pending.map(row => row.dueAt > now ? row.dueAt : now + 8000),
      ...rows.flatMap(row => row.status === 'active' && row.nextBannerAt ? [Math.max(row.nextBannerAt, now + 50)] : []));
    const recoverable = rows.some(row => row.status === 'active' && (row.audio === 'blocked' || row.input?.soundMode === 'alarm' || row.nextBannerAt));
    if (!pending.length && !recoverable && this.channel) return;
    const health = this.playing.size ? 4000 : 20000;
    const delay = Math.max(50, Math.min(health, this.yieldUntil > now && Number.isFinite(this.yieldUntil) ?
      this.yieldUntil - now : Number.isFinite(next) ? next - now : health));
    this.timer = setTimeout(this.wake, delay);
  }
  async revoke(): Promise<void> { await this.initialized; this.revoked = true; this.reconciled = false; this.epoch++; this.audio.stop(); this.playing.clear(); this.chimeId = null; await this.store.revoke(this.namespace, this.now()); this.notify(); }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; if (this.timer) clearTimeout(this.timer); this.channel?.removeEventListener('message', this.changed); this.channel?.close();
    if (typeof window !== 'undefined') { window.removeEventListener('pagehide', this.pageHide); window.removeEventListener('pageshow', this.pageShow); document.removeEventListener('freeze', this.pageHide); document.removeEventListener('resume', this.pageShow); window.removeEventListener('karmyatra:alarms-due', this.wake); document.removeEventListener('visibilitychange', this.visibility); }
    void this.yieldOwner().catch(this.onError);
  }
}

/** Revoke a namespace even when its React controller is not mounted. */
export async function revokeWebWorkspace(namespace: string): Promise<void> {
  const store = new AlertWebStore();
  try { await store.revoke(namespace); }
  finally { await store.close(); }
  webAlertAudio.stop();
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('karmyatra-alerts');
    channel.postMessage('changed'); channel.close();
  }
}
