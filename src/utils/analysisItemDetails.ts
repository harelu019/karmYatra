import type { Goal } from '@/types/goals';
import type { HabitDefinition, HabitHistory } from '@/types/habits';
import type { SegmentTask } from '@/types/tasks';
import type { Category } from '@/types/categories';
import { activityDateId } from './activityDay';
import { isHabitCompletedOnDate, type ResolvedAnalysisWindow } from './analysisTelemetry';
import { CHALLENGE_STATUS_LABELS, type DayChallenge } from './dayChallenges';
import { getHabitsScheduledForDate } from './habitLibrary';
import { getHabitTargetBounds, getHabitTargetLabel } from './habitTargets';
import { parseLocalDateId } from './localDate';
import { taskTimestamp } from './taskLists';

export interface AnalysisItemDetails {
  tasks: string[];
  habits: string[];
  goals: string[];
}

interface AnalysisItemDetailsInput {
  window: ResolvedAnalysisWindow;
  todayId: string;
  dayBoundaryHour: number;
  tasks: SegmentTask[];
  habits: HabitDefinition[];
  habitHistory: HabitHistory;
  goals: Goal[];
  categories: Category[];
  includeGoalLinks: boolean;
  includeNotes: boolean;
}

function quoted(value: string): string {
  return JSON.stringify(value.trim());
}

function dateOf(value: SegmentTask['completedAt'], boundaryHour: number): string | undefined {
  if (typeof value === 'string' && parseLocalDateId(value)) return value;
  const time = taskTimestamp(value);
  return time ? activityDateId(new Date(time), boundaryHour) : undefined;
}

export function buildAnalysisChallengeDetails(challenges: DayChallenge[], includeNotes: boolean): string[] {
  if (!challenges.length) return [];
  const ordered = [...challenges].sort((a, b) => a.dateId.localeCompare(b.dateId) || a.createdAt.localeCompare(b.createdAt));
  const counts = { open: 0, met: 0, unmet: 0 };
  const rows = ordered.map(challenge => {
    counts[challenge.status] += 1;
    const notes = includeNotes && challenge.notes.trim() ? ` · notes ${quoted(challenge.notes)}` : '';
    return `- ${challenge.dateId} · ${quoted(challenge.title)} · ${CHALLENGE_STATUS_LABELS[challenge.status].toLowerCase()}${notes}`;
  });
  return [`- ${counts.met} won · ${counts.unmet} lost · ${counts.open} open`, ...rows];
}

export function buildAnalysisItemDetails({ window, todayId, dayBoundaryHour, tasks, habits, habitHistory, goals, categories, includeGoalLinks, includeNotes }: AnalysisItemDetailsInput): AnalysisItemDetails {
  const { startDateId, endDateId } = window;
  const inRange = (date: string | undefined) => Boolean(date && date >= startDateId && date <= endDateId);
  const goalsById = new Map(includeGoalLinks ? goals.map(goal => [goal.id, goal]) : []);
  const categoryNames = new Map(categories.map(category => [category.id, category.name]));
  const taskLines = tasks.filter(task => inRange(task.dateId) && !task.deletedAt && !task.isInbox)
    .sort((a, b) => a.dateId.localeCompare(b.dateId))
    .map(task => {
      const completedOn = task.status === 'finished' ? dateOf(task.completedAt, dayBoundaryHour) : undefined;
      const goal = task.goalId ? goalsById.get(task.goalId) : undefined;
      const category = task.categoryId ? categoryNames.get(task.categoryId) : undefined;
      const checklist = task.subtasks?.length
        ? ` · checklist ${task.subtasks.filter(item => item.completed).length}/${task.subtasks.length}` : '';
      const notes = includeNotes && task.notes?.trim() ? ` · notes ${quoted(task.notes)}` : '';
      const outcome = task.status === 'pending' && task.dateId < todayId ? 'pending, past planned day' : task.status;
      return `- ${task.dateId} · ${quoted(task.title)} · ${outcome}` +
        (completedOn ? ` · completed ${completedOn}` : '') +
        (task.dueDate ? ` · due ${task.dueDate}` : '') +
        (task.priority ? ` · P${task.priority}` : '') +
        (task.estimatedMinutes ? ` · estimate ${task.estimatedMinutes} min` : '') +
        (task.actualMinutes ? ` · recorded ${task.actualMinutes} min` : '') +
        (category ? ` · category ${quoted(category)}` : '') +
        (goal ? ` · goal ${quoted(goal.title)}` : '') + checklist + notes;
    });

  const habitLinesById = new Map<string, { habit: HabitDefinition; days: string[]; unit: string }>();
  for (const day of window.dayIds) {
    if (day > todayId || !habits.length) break;
    for (const habit of getHabitsScheduledForDate(habits, habitHistory, day, todayId)) {
      let entries = habitLinesById.get(habit.id);
      if (!entries) {
        entries = { habit, days: [], unit: getHabitTargetBounds(habit).unit };
        habitLinesById.set(habit.id, entries);
      }
      const state = habitHistory[habit.id]?.[day];
      // A weekly target has flexible days. Only report observable outcomes for those dates.
      if (!state && habit.schedule?.type === 'weekly_frequency') continue;
      const completed = isHabitCompletedOnDate(habit, habitHistory, day);
      const outcome = state?.status === 'skipped' ? 'skipped'
        : completed ? (state?.isMinimumVersion ? 'met minimum' : 'met')
        : state ? 'logged, target unmet' : 'no log';
      const value = typeof state?.value === 'number' && Number.isFinite(state.value)
        ? ` (${state.value} ${entries.unit})` : '';
      entries.days.push(`${day} ${outcome}${value}`);
    }
  }
  const habitLines = [...habitLinesById.values()].map(({ habit, days }) => {
    const weekly = habit.schedule?.type === 'weekly_frequency' ? ` · target ${Math.max(1, habit.schedule.targetCount ?? 1)} per week` : '';
    const target = habit.type !== 'checkmark' ? ` · ${getHabitTargetLabel(habit)}` : '';
    return `- ${quoted(habit.name)}${weekly}${target} · ${days.length ? days.join(' | ') : 'no recorded outcomes in this period'}`;
  });

  const goalLines = goals.flatMap(goal => {
    const createdOn = dateOf(goal.createdAt, dayBoundaryHour);
    const completedOn = dateOf(goal.completedAt, dayBoundaryHour);
    const archivedOn = dateOf(goal.archivedAt, dayBoundaryHour);
    const updatedOn = dateOf(goal.updatedAt, dayBoundaryHour);
    const checkIns = (goal.checkInNotes ?? []).filter(entry => inRange(entry.date)).sort((a, b) => a.date.localeCompare(b.date));
    const closedOn = archivedOn ?? completedOn ?? (goal.status === 'archived' || goal.status === 'broken' || goal.status === 'completed' ? updatedOn : undefined);
    const overlaps = (!createdOn || createdOn <= endDateId) && (!closedOn || closedOn >= startDateId);
    if (!overlaps && checkIns.length === 0) return [];

    const progress = typeof goal.currentValue === 'number' && typeof goal.targetValue === 'number'
      ? ` · current progress ${goal.currentValue}/${goal.targetValue}${goal.progressUnit ? ` ${quoted(goal.progressUnit)}` : ''}` : '';
    const description = includeNotes && goal.description?.trim() ? ` · description ${quoted(goal.description)}` : '';
    return [
      `- ${quoted(goal.title)} · current status ${goal.status}${goal.status === goal.health ? '' : `, ${goal.health}`} · ${goal.horizon} ${goal.type}` +
        (createdOn ? ` · created ${createdOn}` : '') + (completedOn ? ` · completed ${completedOn}` : '') +
        (archivedOn ? ` · archived ${archivedOn}` : '') + (goal.deadline ? ` · due ${goal.deadline}` : '') + progress + description,
      ...checkIns.map(entry => `  - ${entry.date} check-in · ${entry.health}${includeNotes && entry.note?.trim() ? ` · ${quoted(entry.note)}` : ''}`),
    ];
  });

  return { tasks: taskLines, habits: habitLines, goals: goalLines };
}
