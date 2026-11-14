import type { HabitDefinition } from '../types/habits';

export function getHabitTargetBounds(habit: HabitDefinition): { min?: number; max?: number; unit: string } {
  if (habit.type === 'time_based') {
    const target = habit.targetFocusMinutes;
    return habit.targetOperator === 'at_most'
      ? { max: target, unit: 'min' }
      : { min: target, unit: 'min' };
  }

  const min = habit.targetOperator === 'at_most' ? undefined : habit.targetAtLeast;
  return { min, max: habit.targetAtMost, unit: habit.unit || 'units' };
}

export function isHabitTargetMet(habit: HabitDefinition, value: number): boolean {
  if (!Number.isFinite(value)) return false;
  const { min, max } = getHabitTargetBounds(habit);
  return (min === undefined || value >= min) && (max === undefined || value <= max);
}

export function getHabitTargetLabel(habit: HabitDefinition): string {
  const { min, max, unit } = getHabitTargetBounds(habit);
  if (min !== undefined && max !== undefined) return `Between ${min} and ${max} ${unit}`;
  if (max !== undefined) return `At most ${max} ${unit}`;
  if (min !== undefined) return `At least ${min} ${unit}`;
  return habit.type === 'checkmark' ? 'Checkmark' : 'No target set';
}
