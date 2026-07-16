import type { HabitDefinition } from '../types/habits';

export function coerceHabitDefinition(habit: unknown): HabitDefinition | null {
  if (typeof habit === 'string') {
    const name = habit.trim();
    if (!name) return null;
    return {
      id: `legacy_${name.toLowerCase().replace(/\s+/g, '_')}`,
      name,
    type: 'checkmark',
    allowSkipDays: false,
    skipDays: [],
    backlogTracking: { enabled: false },
    schedule: { type: 'daily' },
    archivedAt: null,
  };
  }

  if (!habit || typeof habit !== 'object') return null;
  const candidate = habit as Partial<HabitDefinition>;
  const name = typeof candidate.name === 'string' ? candidate.name.trim() : '';
  if (!name) return null;

  return {
    id: typeof candidate.id === 'string' ? candidate.id : `legacy_${name.toLowerCase().replace(/\s+/g, '_')}`,
    name,
    type: candidate.type === 'numerical' ? 'numerical' : 'checkmark',
    unit: typeof candidate.unit === 'string' && candidate.unit.trim() ? candidate.unit.trim() : undefined,
    targetAtLeast: typeof candidate.targetAtLeast === 'number' ? candidate.targetAtLeast : undefined,
    targetAtMost: typeof candidate.targetAtMost === 'number' ? candidate.targetAtMost : undefined,
    allowSkipDays: Boolean(candidate.allowSkipDays),
    skipDays: Array.isArray(candidate.skipDays)
      ? candidate.skipDays.filter((day): day is number => typeof day === 'number')
      : [],
    backlogTracking: candidate.backlogTracking && typeof candidate.backlogTracking === 'object'
      ? {
          enabled: Boolean(candidate.backlogTracking.enabled),
          enabledSince: typeof candidate.backlogTracking.enabledSince === 'string' ? candidate.backlogTracking.enabledSince : undefined,
          countSkippedDays: Boolean(candidate.backlogTracking.countSkippedDays),
          baselineBacklog: typeof candidate.backlogTracking.baselineBacklog === 'number' ? candidate.backlogTracking.baselineBacklog : undefined,
          baselineDate: typeof candidate.backlogTracking.baselineDate === 'string' ? candidate.backlogTracking.baselineDate : undefined,
        }
      : { enabled: false },
    schedule: candidate.schedule ?? { type: 'daily' },
    archivedAt: candidate.archivedAt === undefined ? null : candidate.archivedAt,
    createdAt: candidate.createdAt,
    updatedAt: candidate.updatedAt,
  };
}
