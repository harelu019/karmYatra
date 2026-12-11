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
    type: candidate.type === 'numerical' || candidate.type === 'time_based' ? candidate.type : 'checkmark',
    unit: typeof candidate.unit === 'string' && candidate.unit.trim() ? candidate.unit.trim() : undefined,
    targetAtLeast: typeof candidate.targetAtLeast === 'number' ? candidate.targetAtLeast : undefined,
    targetAtMost: typeof candidate.targetAtMost === 'number' ? candidate.targetAtMost : undefined,
    targetOperator: candidate.targetOperator === 'at_most' ? 'at_most' : candidate.targetOperator === 'at_least' ? 'at_least' : undefined,
    targetFocusMinutes: typeof candidate.targetFocusMinutes === 'number' ? candidate.targetFocusMinutes : undefined,
    expectedMinutes: typeof candidate.expectedMinutes === 'number' && Number.isFinite(candidate.expectedMinutes) && candidate.expectedMinutes > 0 ? candidate.expectedMinutes : undefined,
    notes: typeof candidate.notes === 'string' ? candidate.notes.trim().slice(0, 2000) : undefined,
    icon: typeof candidate.icon === 'string' ? candidate.icon : undefined,
    sortOrder: typeof candidate.sortOrder === 'number' && Number.isFinite(candidate.sortOrder) ? candidate.sortOrder : undefined,
    categoryId: typeof candidate.categoryId === 'string' ? candidate.categoryId : undefined,
    minimumTarget: typeof candidate.minimumTarget === 'number' ? candidate.minimumTarget : undefined,
    showInHeader: Boolean(candidate.showInHeader),
    trackStreaks: candidate.trackStreaks !== false,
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
    createdOnDate: typeof candidate.createdOnDate === 'string' ? candidate.createdOnDate : undefined,
    archivedOnDate: typeof candidate.archivedOnDate === 'string' ? candidate.archivedOnDate : null,
    restDays: Array.isArray(candidate.restDays) ? candidate.restDays.filter((day): day is string => typeof day === 'string') : undefined,
    isSystemHabit: candidate.isSystemHabit ? true : undefined,
    systemHabitKind:
      candidate.systemHabitKind === 'start_on_time' || candidate.systemHabitKind === 'end_on_time'
        ? candidate.systemHabitKind
        : undefined,
    createdAt: candidate.createdAt,
    updatedAt: candidate.updatedAt,
  };
}
