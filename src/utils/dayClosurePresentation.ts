/**
 * Pure presentation helpers for Day Closure collapsible section headers and task triage tokens.
 * Keeps summary strings deterministic, scannable, and thoroughly testable without DOM dependencies.
 */

import type { TaskTriageAction } from '@/lib/dayClosureIntent';

export type TaskTriageVisualTone = 'keep' | 'carry' | 'drop';

export function resolveTaskTriageVisualTone(action: TaskTriageAction | undefined): TaskTriageVisualTone {
  if (action === 'keep') return 'keep';
  if (action === 'drop') return 'drop';
  return 'carry';
}

export function formatSummarySectionPreview(input: {
  sessionsLoading: boolean;
  sessionsError?: string | null;
  focusLabel: string;
  tasksLoading: boolean;
  tasksError?: string | null;
  tasksCompleted: number;
  tasksPlanned: number;
  untrackedLabel?: string | null;
}): string {
  const parts: string[] = [];
  if (!input.sessionsLoading && !input.sessionsError) {
    parts.push(`${input.focusLabel} focus`);
  }
  if (!input.tasksLoading && !input.tasksError) {
    parts.push(`${input.tasksCompleted}/${input.tasksPlanned} tasks`);
  }
  if (input.untrackedLabel) {
    parts.push(`${input.untrackedLabel} untracked`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'Focus, tasks & time balance';
}

export function formatUnfinishedTasksPreview(input: {
  loading: boolean;
  error?: string | null;
  pendingCount: number;
  completedCount: number;
  triageCounts: { carry: number; keep: number; drop: number };
}): string {
  if (input.loading) return 'Loading tasks…';
  if (input.error) return 'Unavailable';
  if (input.pendingCount === 0 && input.completedCount === 0) return '0 tasks';

  const parts: string[] = [];
  if (input.pendingCount > 0) {
    const breakdown: string[] = [];
    if (input.triageCounts.carry > 0) breakdown.push(`${input.triageCounts.carry} Tomorrow`);
    if (input.triageCounts.keep > 0) breakdown.push(`${input.triageCounts.keep} Today`);
    if (input.triageCounts.drop > 0) breakdown.push(`${input.triageCounts.drop} Drop`);
    parts.push(
      breakdown.length > 0
        ? `${input.pendingCount} pending (${breakdown.join(' · ')})`
        : `${input.pendingCount} pending`,
    );
  }
  if (input.completedCount > 0) {
    parts.push(`${input.completedCount} done`);
  }
  return parts.join(' · ');
}

export function formatDayRatingPreview(input: {
  rating: number;
  maxStars: number;
  label?: string;
}): string {
  if (!input.maxStars) return 'Rating hidden for this method';
  if (input.rating <= 0) return 'Not rated yet';
  return input.label
    ? `${input.rating}/${input.maxStars} · ${input.label}`
    : `${input.rating}/${input.maxStars} stars`;
}

export function formatReflectionPreview(input: {
  answeredPrompts: number;
  totalPrompts: number;
  words: number;
  protectedClear?: boolean;
}): string {
  if (input.protectedClear) return 'Previous writing protected · Open to restore or confirm';
  if (input.answeredPrompts === 0) return `0/${input.totalPrompts} prompts · Not written yet`;
  return `${input.answeredPrompts}/${input.totalPrompts} prompts · ${input.words} ${input.words === 1 ? 'word' : 'words'}`;
}

export function formatTomorrowTasksPreview(input: {
  total: number;
  carriedCount: number;
}): string {
  if (input.total === 0) return 'None planned';
  if (input.carriedCount > 0) {
    return `${input.total} ${input.total === 1 ? 'task' : 'tasks'} (${input.carriedCount} carried)`;
  }
  return `${input.total} ${input.total === 1 ? 'task' : 'tasks'}`;
}

export function formatTomorrowPrioritiesPreview(input: {
  selectedCount: number;
  limit: number;
  candidateCount: number;
}): string {
  if (input.candidateCount === 0) return 'No candidate tasks yet';
  if (input.selectedCount === 0) return `0/${input.limit} chosen`;
  if (input.selectedCount > input.limit) {
    return `${input.selectedCount}/${input.limit} chosen · Over limit`;
  }
  return `${input.selectedCount}/${input.limit} chosen`;
}

export function formatCalendarSectionPreview(input: {
  isClosedWithCross: boolean;
  isClosedWithoutCross: boolean;
  isPreparedToday: boolean;
  hasPending: boolean;
}): string {
  if (input.isClosedWithCross) return 'Cross saved';
  if (input.isPreparedToday) return 'Cross prepared for close';
  if (input.hasPending) return 'Queued review waiting';
  if (input.isClosedWithoutCross) return 'Closed without cross';
  return 'Mark day cross & review';
}

export function formatHabitsSectionPreview(input: {
  loading: boolean;
  error?: string | null;
  total: number;
  completed: number;
  skipped: number;
}): string {
  if (input.loading) return 'Loading habits…';
  if (input.error) return 'Unavailable';
  if (input.total === 0) return 'No habits scheduled';
  const parts = [`${input.completed}/${input.total} done`];
  if (input.skipped > 0) parts.push(`${input.skipped} skipped`);
  return parts.join(' · ');
}

export function formatChallengesSectionPreview(input: {
  loading: boolean;
  error?: string | null;
  total: number;
  met: number;
  open: number;
}): string {
  if (input.loading) return 'Loading challenges…';
  if (input.error) return 'Unavailable';
  if (input.total === 0) return 'No challenges';
  const parts = [`${input.met}/${input.total} met`];
  if (input.open > 0) parts.push(`${input.open} open`);
  return parts.join(' · ');
}

export function formatCommitmentsSectionPreview(input: {
  kind: 'goals' | 'promises';
  loading?: boolean;
  error?: string | null;
  locked?: boolean;
  active: number;
  onTrack: number;
  atRisk: number;
}): string {
  if (input.locked) return 'Locked · Enter PIN to review';
  if (input.loading) return `Loading ${input.kind}…`;
  if (input.error) return 'Unavailable';
  if (input.active === 0) return `No active ${input.kind}`;
  const parts = [`${input.active} active`];
  if (input.onTrack > 0) parts.push(`${input.onTrack} on track`);
  if (input.atRisk > 0) parts.push(`${input.atRisk} at risk`);
  return parts.join(' · ');
}
