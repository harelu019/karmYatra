import type { AlertInput, AlertRow } from './model';
import { applyAlertPolicy, type AlertFact } from './planner';
import type { LuminaSettings } from '@/types/settings';

interface SourceReadiness {
  tasksLoading: boolean;
  calendarLoading: boolean;
  remoteLoading: boolean;
}

/** Keep accepted roots (including those with pending snoozes) during a source handoff.
 * An authoritative removal still cancels the root and every descendant. */
export function retainAcceptedAlerts(
  inputs: Map<string, AlertInput>, rows: AlertRow[], facts: AlertFact[],
  settings: LuminaSettings, readiness: SourceReadiness,
) {
  const byId = new Map(rows.map(row => [row.id, row]));
  const eligible = new Set<string>();
  for (const row of rows) {
    if (row.status !== 'armed' && row.status !== 'active') continue;
    // Older web journals can have a chain of snoozes. Native snoozes point straight to the root.
    let root = row;
    const path = new Set<string>();
    while (root.parentId && byId.has(root.parentId) && !path.has(root.id)) {
      path.add(root.id);
      root = byId.get(root.parentId)!;
    }
    if (!root.parentId) eligible.add(root.id);
  }
  for (const id of eligible) {
    if (inputs.has(id)) continue;
    const row = byId.get(id)!;
    const loading = row.category === 'task' && readiness.tasksLoading ||
      row.category === 'calendar' && readiness.calendarLoading || row.remoteTimer && readiness.remoteLoading;
    if (loading) {
      const { status: _status, updatedAt: _updatedAt, audio: _audio, banner: _banner, parentId: _parentId, ...input } = row;
      inputs.set(id, input);
      continue;
    }
    // A rolling enumeration can omit earlier milestones of the same running Flow
    // or earlier days of a still-enabled routine. Preserve already active/snoozed
    // rows only when their source and current policy continue to permit delivery.
    if (row.status !== 'active' && row.status !== 'snoozed') continue;
    if (row.category !== 'flow' && row.category !== 'routine') continue;
    const prefix = id.slice(0, id.lastIndexOf(':') + 1);
    const current = facts.find(fact => fact.category === row.category && fact.id.startsWith(prefix));
    if (!current) continue;
    const input = applyAlertPolicy({...current, id, fireAt: row.fireAt, title: row.title, body: row.body}, settings);
    if (input) inputs.set(id, input);
  }
}
