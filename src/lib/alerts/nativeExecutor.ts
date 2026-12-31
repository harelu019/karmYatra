import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { legacyOccurrenceId } from './legacyLedger';
import type { AlertExecutor, AlertInput, AlertRow } from './model';
import { readStorageJson } from '@/lib/safeJson';

interface Snapshot { namespace: string; revision: number; pending: AlertRow[]; active: AlertRow[]; recent: AlertRow[] }
let commandQueue: Promise<unknown> = Promise.resolve();
function ordered<T>(work: () => Promise<T>): Promise<T> {
  const result = commandQueue.then(work);
  commandQueue = result.catch(() => {});
  return result;
}
type LegacyEntry = {alertJournal?:number; status?: string; fireAt?: number; snoozedUntil?: number};
function loadLegacy(namespace: string): Record<string, LegacyEntry> {
  const parsed = readStorageJson<{ version?: number; entries?: Record<string, LegacyEntry> } | null>(
    `karmyatra:notification-schedule:v1:${namespace}`,
    { fallback: null },
  );
  if (parsed?.version === 1 && parsed.entries && typeof parsed.entries === 'object') return parsed.entries;
  return {};
}
/** Handles logout before the workspace renderer has attached its executor. */
export function revokeNativeWorkspace(namespace: string) {
  return ordered(async () => {
    const epoch = await invoke<number>('get_native_alert_epoch');
    if (await invoke<string | null>('get_native_alert_namespace') === namespace) {
      await invoke('revoke_native_alerts', { namespace, epoch });
    }
  });
}
export class NativeAlertExecutor implements AlertExecutor {
  private revision = 0;
  private ready = false;
  private epoch = 0;
  private disposed = false;
  private legacy: Record<string,LegacyEntry>;
  private unlisten: (() => void)[] = [];
  constructor(private namespace: string, private onChange: () => void, onError: (error: unknown) => void, private accepts: (input: AlertInput) => boolean = () => true) {
    this.legacy = loadLegacy(namespace);
    for (const event of ['desktop:alerts-changed','desktop:notification-fired','desktop:attention-requested']) {
      void listen(event, () => { if (!this.disposed) this.onChange(); }).then(stop => {
        if (this.disposed) stop(); else this.unlisten.push(stop);
      }).catch(onError);
    }
  }
  reconcile(alarms: AlertInput[]) {
    return ordered(async () => {
      if (this.disposed) return;
      if (!this.ready) {
        const expectedEpoch = await invoke<number>('get_native_alert_epoch');
        if (this.disposed) return;
        this.epoch = await invoke<number>('bind_native_alert_namespace',{namespace:this.namespace,expectedEpoch});
        const state = await this.snapshot();
        this.revision = state.revision;
        this.ready = true;
      }
      if (this.disposed) return;
      const inputs = alarms.filter(this.accepts).flatMap(input => {
        const previous = this.legacy[legacyOccurrenceId(input.id)];
        const old = this.legacy[input.id] ?? (previous?.fireAt === input.fireAt ? previous : undefined);
        if (old?.alertJournal === 2) return [input];
        if (old?.status === 'delivered') return [];
        const until = old?.snoozedUntil ?? old?.fireAt;
        if (old?.status === 'snoozed' && until && Number.isFinite(until)) {
          return [{...input, id:`${input.id}:snooze:legacy`, fireAt:until, expiresAt:until + input.expiresAt - input.fireAt}];
        }
        return [input];
      });
      const submitted = inputs.map(input => ({...input, taskId:input.taskId ?? '',
        highPriority:input.soundMode === 'alarm', alarmSound:input.soundMode !== 'silent' }));
      const revision = ++this.revision;
      const accepted = await invoke<{revision:number}>('reconcile_native_alerts', {namespace:this.namespace, epoch:this.epoch, revision, alarms:submitted});
      if (accepted.revision !== revision) throw new Error('Desktop schedule revision was superseded.');
      if (!this.disposed) this.onChange();
    });
  }
  private snapshot() { return invoke<Snapshot>('get_native_alert_state',{namespace:this.namespace}); }
  async read() {
    if (!this.ready && await invoke<string>('get_native_alert_namespace') !== this.namespace) return [];
    const state = await this.snapshot();
    return [...state.pending,...state.active,...state.recent];
  }
  private act(command: string, payload: { id: string; minutes?: number }) {
    return ordered(async () => {
      if (this.disposed) throw new Error('This workspace is no longer open.');
      // A recovered row can be visible before React finishes loading settings.
      // Read the fence before checking identity so a switch can only reject the action.
      const epoch = this.ready ? this.epoch : await invoke<number>('get_native_alert_epoch');
      if (!this.ready && await invoke<string>('get_native_alert_namespace') !== this.namespace) {
        throw new Error('This reminder belongs to another workspace.');
      }
      await invoke(command, { namespace: this.namespace, epoch, ...payload });
      if (!this.disposed) this.onChange();
    });
  }
  acknowledge(id: string) { return this.act('acknowledge_native_alert', { id }); }
  snooze(id: string, minutes: number) { return this.act('snooze_native_alert', { id, minutes }); }
  revoke() {
    this.dispose();
    return ordered(async () => {
      if (this.ready || await invoke<string|null>('get_native_alert_namespace') === this.namespace) {
        await invoke('revoke_native_alerts', {namespace:this.namespace, epoch:this.ready ? this.epoch : await invoke<number>('get_native_alert_epoch')});
      }
    });
  }
  dispose() { this.disposed = true; this.unlisten.splice(0).forEach(stop => stop()); }
}
