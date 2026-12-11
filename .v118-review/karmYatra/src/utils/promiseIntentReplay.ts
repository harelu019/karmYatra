import { promiseBreakCount, promiseHealCount, promiseHealLimit } from './promiseHealing';

export interface PromiseReplayIntent {
  id: string;
  createdAt: string;
  before?: Record<string, unknown>;
}

function lifecycleValue(value: Record<string, unknown>, key: string): unknown {
  if (key === 'healCount') return promiseHealCount(value);
  if (key === 'healLimit') return promiseHealLimit(value);
  if (key === 'breakCount') return promiseBreakCount(value);
  if (key === 'status') return value.status || 'active';
  if (key === 'healedAt') return value.healedAt || [];
  return value[key] ?? null;
}

/** A receipt survives a lost acknowledgement; unrelated remote text edits are safe. */
export function validatePromiseIntentReplay(current: Record<string, unknown>, intent?: PromiseReplayIntent, updateKeys: string[] = []): 'apply' | 'already-saved' {
  if (!intent) return 'apply';
  if (current.lastPromiseIntentId === intent.id) return 'already-saved';
  if (!intent.before) return 'apply'; // Older queues still use the live lifecycle guards.
  const keys = new Set(['status', 'archivedStatus', 'healCount', 'healLimit', 'breakCount', 'healedAt', ...updateKeys.filter(key => key !== 'updatedAt')]);
  for (const key of keys) {
    if (JSON.stringify(lifecycleValue(current, key)) !== JSON.stringify(lifecycleValue(intent.before, key))) {
      throw new Error('This promise changed after your action was saved on this device. Review its latest status and history in Sync status.');
    }
  }
  return 'apply';
}
