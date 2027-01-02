import { format } from 'date-fns';
import type { Goal } from '@/types/goals';
import type { HabitDefinition, HabitHistory, TimeSegment } from '@/types/habits';
import type { DayRecord } from '@/types/dayCycle';
import type { FocusSession } from '@/types/focus';
import type { SegmentTask } from '@/types/tasks';
import type { Category } from '@/types/categories';
import { activityDateId } from './activityDay';
import { isHabitCompletedOnDate, type ResolvedAnalysisWindow } from './analysisTelemetry';
import { CHALLENGE_STATUS_LABELS, type DayChallenge } from './dayChallenges';
import { focusSecondsWithin, getReviewDayBounds } from './dayReviewSummary';
import { formatDurationSeconds } from './focusTime';
import { formatVarianceLabel } from './dayScheduleTiming';
import { getHabitsScheduledForDate, getHistoricalHabitsForDateWithMeta, type HabitLibraryRecords } from './habitLibrary';
import { getHabitTargetBounds, getHabitTargetLabel } from './habitTargets';
import { parseLocalDateId } from './localDate';
import { collectTaskHierarchy, compareTaskManualOrder, taskTimestamp } from './taskLists';
import { computeEffectiveEstimateMinutes } from './taskHierarchy';

export interface DailyScheduleDocSummary {
  segments: TimeSegment[];
  allDayHabits: HabitDefinition[];
}

export interface AnalysisItemDetails {
  tasks: string[];
  dailyPriorities?: string[];
  trashedTasks?: string[];
  movedTasks?: string[];
  habits: string[];
  goals: string[];
  dayTimings?: string[];
  plannedSchedules?: string[];
  sessionNotes?: string[];
}

interface AnalysisItemDetailsInput {
  window: ResolvedAnalysisWindow;
  todayId: string;
  dayBoundaryHour: number;
  tasks: SegmentTask[];
  trashedTasks?: SegmentTask[];
  habits: HabitDefinition[];
  allHabitRecords?: HabitLibraryRecords;
  allDayHabitsMap?: Record<string, DailyScheduleDocSummary>;
  habitHistory: HabitHistory;
  goals: Goal[];
  dayRecords?: DayRecord[];
  focusSessions?: FocusSession[];
  categories: Category[];
  includeGoalLinks: boolean;
  includeNotes: boolean;
  includeWholeTruth?: boolean;
}

function quoted(value: string): string {
  return JSON.stringify(value.trim());
}

function dateOf(value: SegmentTask['completedAt'], boundaryHour: number): string | undefined {
  if (typeof value === 'string' && parseLocalDateId(value)) return value;
  const time = taskTimestamp(value);
  return time ? activityDateId(new Date(time), boundaryHour) : undefined;
}

function clockOf(iso?: string): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? format(new Date(ms), 'HH:mm') : null;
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

export function buildAnalysisItemDetails({
  window,
  todayId,
  dayBoundaryHour,
  tasks,
  trashedTasks = [],
  habits,
  allHabitRecords = {},
  allDayHabitsMap = {},
  habitHistory,
  goals,
  dayRecords = [],
  focusSessions = [],
  categories,
  includeGoalLinks,
  includeNotes,
  includeWholeTruth = false,
}: AnalysisItemDetailsInput): AnalysisItemDetails {
  const { startDateId, endDateId } = window;
  const [windowStartMs] = getReviewDayBounds(startDateId, dayBoundaryHour);
  const [, windowEndMs] = getReviewDayBounds(endDateId, dayBoundaryHour);
  const inRange = (date: string | undefined) => Boolean(date && date >= startDateId && date <= endDateId);
  const goalsById = new Map(includeGoalLinks ? goals.map(goal => [goal.id, goal]) : []);
  const categoryNames = new Map(categories.map(category => [category.id, category.name]));

  // Keep daily picks separate from P1/P2/P3: a user can choose any task as a
  // day-start priority, and the closure snapshot is the reliable daily total.
  const priorityTasks = new Map(tasks.map(task => [task.id, task]));
  const activeHierarchy = collectTaskHierarchy(tasks.filter((task) => !task.deletedAt));
  const focusSecondsByTaskAndDay = new Map<string, number>();
  for (const record of dayRecords) {
    if (!inRange(record.dateId)) continue;
    const [dayStart, dayEnd] = getReviewDayBounds(record.dateId, dayBoundaryHour);
    for (const session of focusSessions) {
      const overlapSeconds = focusSecondsWithin(session, dayStart, dayEnd);
      if (overlapSeconds <= 0) continue;
      // Saved task splits can span the day boundary, so scale them to the
      // portion of this session that actually belongs to the reviewed day.
      const scale = overlapSeconds / session.durationSeconds;
      const allocations = session.taskAttributions?.length
        ? session.taskAttributions
        : session.taskId
          ? [{ taskId: session.taskId, durationSeconds: session.durationSeconds }]
          : [];
      for (const allocation of allocations) {
        if (!allocation.taskId || !Number.isFinite(allocation.durationSeconds)) continue;
        const key = `${record.dateId}:${allocation.taskId}`;
        focusSecondsByTaskAndDay.set(key, (focusSecondsByTaskAndDay.get(key) ?? 0) + allocation.durationSeconds * scale);
      }
    }
  }
  const dailyPriorityLines = dayRecords
    .filter(record => inRange(record.dateId) && (record.topPriorities?.length ?? 0) > 0)
    .sort((a, b) => a.dateId.localeCompare(b.dateId))
    .flatMap(record => {
      const priorities = [...new Set(record.topPriorities ?? [])];
      const prioritySet = new Set(priorities);
      const snapshot = record.summarySnapshot;
      const rows = priorities.flatMap(priorityId => {
        const task = priorityTasks.get(priorityId) ?? tasks.find(candidate => candidate.title === priorityId);
        if (!task) return [`  - ${quoted(priorityId)} · task record unavailable`];

        // Current task state can change after closure. Show its completion date
        // alongside the saved daily aggregate instead of claiming false history.
        const completedOn = task.status === 'finished' ? dateOf(task.completedAt, dayBoundaryHour) : undefined;
        const outcome = task.status === 'finished'
          ? `currently finished${completedOn ? ` on ${completedOn}` : ''}`
          : `currently ${task.status}`;
        const linkedChildren = activeHierarchy.childrenByParentId.get(task.id) ?? [];
        const effectiveMinutes = computeEffectiveEstimateMinutes(task, linkedChildren).effectiveEstimatedMinutes;
        const estimate = effectiveMinutes > 0
          ? ` · estimate ${effectiveMinutes} min` : '';
        const recorded = task.actualMinutes && task.actualMinutes > 0
          ? ` · manually recorded actual ${task.actualMinutes} min` : '';
        const trackedSeconds = focusSecondsByTaskAndDay.get(`${record.dateId}:${task.id}`) ?? 0;
        const tracked = trackedSeconds > 0
          ? ` · Focus-tracked ${formatDurationSeconds(Math.round(trackedSeconds))}`
          : ' · Focus-tracked time not recorded';
        const parentLine = `  - ${quoted(task.title)} · ${outcome}${estimate}${recorded}${tracked}`;
        const childLines = (activeHierarchy.childrenByParentId.get(task.id) ?? [])
          .filter((child) => !prioritySet.has(child.id))
          .map((child) => {
            const childDoneOn = child.status === 'finished' ? dateOf(child.completedAt, dayBoundaryHour) : undefined;
            const childOutcome = child.status === 'finished'
              ? `currently finished${childDoneOn ? ` on ${childDoneOn}` : ''}`
              : `currently ${child.status}`;
            const childEstimate = child.estimatedMinutes && child.estimatedMinutes > 0
              ? ` · estimate ${child.estimatedMinutes} min` : '';
            const childRecorded = child.actualMinutes && child.actualMinutes > 0
              ? ` · manually recorded actual ${child.actualMinutes} min` : '';
            const childTrackedSeconds = focusSecondsByTaskAndDay.get(`${record.dateId}:${child.id}`) ?? 0;
            const childTracked = childTrackedSeconds > 0
              ? ` · Focus-tracked ${formatDurationSeconds(Math.round(childTrackedSeconds))}` : '';
            return `    - [subtask] ${quoted(child.title)} · ${childOutcome}${childEstimate}${childRecorded}${childTracked}`;
          });
        return [parentLine, ...childLines];
      });
      const closure = snapshot
        ? ` · closure snapshot ${snapshot.topPrioritiesCompleted}/${snapshot.topPrioritiesTotal} completed`
        : '';
      return [`- ${record.dateId} · ${priorities.length} day-start priority task${priorities.length === 1 ? '' : 's'}${closure}`, ...rows];
    });

  const inRangeTasks = tasks
    .filter(task => inRange(task.dateId) && !task.deletedAt && !task.isInbox)
    .sort((a, b) => a.dateId.localeCompare(b.dateId) || compareTaskManualOrder(a, b));
  const inRangeIds = new Set(inRangeTasks.map((task) => task.id));
  const inRangeHierarchy = collectTaskHierarchy(inRangeTasks);

  const formatTaskLine = (task: SegmentTask, options: { asSubtaskOfParent?: SegmentTask } = {}) => {
    const completedOn = task.status === 'finished' ? dateOf(task.completedAt, dayBoundaryHour) : undefined;
    const goal = task.goalId ? goalsById.get(task.goalId) : undefined;
    const parentRef = task.parentTaskId ? priorityTasks.get(task.parentTaskId) : undefined;
    const effectiveCategoryId = task.parentTaskId && parentRef ? parentRef.categoryId : task.categoryId;
    const effectivePriority = task.parentTaskId && parentRef ? parentRef.priority : task.priority;
    const category = effectiveCategoryId ? categoryNames.get(effectiveCategoryId) : undefined;
    const effectiveMinutes = computeEffectiveEstimateMinutes(task, inRangeHierarchy.childrenByParentId.get(task.id) ?? []).effectiveEstimatedMinutes;
    const checklist = task.subtasks?.length
      ? ` · checklist ${task.subtasks.filter(item => item.completed).length}/${task.subtasks.length}` : '';
    const notes = includeNotes && task.notes?.trim() ? ` · notes ${quoted(task.notes)}` : '';
    const moveNote = includeWholeTruth && (task.rescheduleCount ?? 0) > 0
      ? ` · rescheduled ${task.rescheduleCount}×${task.originalDateId && task.originalDateId !== task.dateId ? ` (originally ${task.originalDateId})` : ''}`
      : '';
    const outcome = task.status === 'pending' && task.dateId < todayId ? 'pending, past planned day' : task.status;
    const orphanParent = !options.asSubtaskOfParent && task.parentTaskId
      ? priorityTasks.get(task.parentTaskId)
      : undefined;
    const parentContext = orphanParent && !orphanParent.deletedAt
      ? ` · subtask of ${quoted(orphanParent.title)}`
      : '';
    const prefix = options.asSubtaskOfParent
      ? `  - [subtask]${task.dateId !== options.asSubtaskOfParent.dateId ? ` ${task.dateId} ·` : ''} `
      : `- ${task.dateId} · `;
    return `${prefix}${quoted(task.title)} · ${outcome}` +
      (completedOn ? ` · completed ${completedOn}` : '') +
      (task.dueDate ? ` · due ${task.dueDate}` : '') +
      (effectivePriority ? ` · P${effectivePriority}` : '') +
      (effectiveMinutes > 0 ? ` · estimate ${effectiveMinutes} min` : '') +
      (task.actualMinutes ? ` · recorded ${task.actualMinutes} min` : '') +
      (category ? ` · category ${quoted(category)}` : '') +
      (goal ? ` · goal ${quoted(goal.title)}` : '') + parentContext + moveNote + checklist + notes;
  };

  const taskLines = inRangeTasks.flatMap((task) => {
    // Linked subtasks nest directly under their parent when the parent is in this window.
    if (task.parentTaskId && inRangeIds.has(task.parentTaskId)) return [];
    const parentLine = formatTaskLine(task);
    const childLines = (inRangeHierarchy.childrenByParentId.get(task.id) ?? [])
      .map((child) => formatTaskLine(child, { asSubtaskOfParent: task }));
    return [parentLine, ...childLines];
  });

  const trashedTaskLines = includeWholeTruth
    ? trashedTasks
      .filter((task) => {
        const delMs = taskTimestamp(task.deletedAt);
        const delInWin = delMs ? delMs >= windowStartMs && delMs < windowEndMs : false;
        return delInWin || (!task.isInbox && inRange(task.dateId));
      })
      .sort((a, b) => a.dateId.localeCompare(b.dateId))
      .map((task) => {
        const deletedDate = dateOf(task.deletedAt, dayBoundaryHour);
        const notes = includeNotes && task.notes?.trim() ? ` · notes ${quoted(task.notes)}` : '';
        return `- ${task.isInbox ? 'inbox' : task.dateId} · ${quoted(task.title)} · [DELETED${deletedDate ? ` on ${deletedDate}` : ''}] · prior status ${task.status}` +
          (task.originalDateId ? ` · originally ${task.originalDateId}` : '') +
          (task.rescheduleCount ? ` · moved ${task.rescheduleCount}×` : '') + notes;
      })
    : [];

  const movedTaskLines: string[] = [];
  if (includeWholeTruth) {
    const seenMoved = new Set<string>();
    for (const task of [...tasks, ...trashedTasks]) {
      if (task.isInbox || seenMoved.has(task.id)) continue;
      const movesInWin = (task.moveHistory ?? []).filter((m) => inRange(m.from) || inRange(m.to));
      const movedAwayFromWin =
        (task.originalDateId && inRange(task.originalDateId) && task.dateId !== task.originalDateId) ||
        movesInWin.length > 0 ||
        (inRange(task.dateId) && (task.rescheduleCount ?? 0) > 0);
      if (!movedAwayFromWin) continue;
      seenMoved.add(task.id);
      const trail = task.moveHistory?.length
        ? task.moveHistory.slice(-4).map((m) => `${m.from}→${m.to}`).join(', ')
        : `${task.originalDateId ?? '?'}→${task.dateId}`;
      movedTaskLines.push(
        `- ${quoted(task.title)} · moved ${Math.max(1, task.rescheduleCount ?? movesInWin.length)}× (${trail}) · current ${task.deletedAt ? '[DELETED]' : task.status} on ${task.dateId}`
      );
    }
  }

  const habitLinesById = new Map<string, { habit: HabitDefinition; lifecycleStatus: 'active' | 'archived' | 'deleted'; days: string[]; unit: string }>();
  for (const day of window.dayIds) {
    if (day > todayId) break;
    if (includeWholeTruth) {
      const dayDoc = allDayHabitsMap[day];
      const placements = dayDoc ? [...dayDoc.allDayHabits, ...dayDoc.segments.flatMap((s) => s.habits)] : [];
      const dayMetaList = getHistoricalHabitsForDateWithMeta(habits, placements, allHabitRecords, habitHistory, day, todayId);
      for (const meta of dayMetaList) {
        const habit = meta.habit;
        let entries = habitLinesById.get(habit.id);
        if (!entries) {
          entries = { habit, lifecycleStatus: meta.lifecycleStatus, days: [], unit: getHabitTargetBounds(habit).unit };
          habitLinesById.set(habit.id, entries);
        } else if (meta.lifecycleStatus !== 'active') {
          entries.lifecycleStatus = meta.lifecycleStatus;
        }
        const state = habitHistory[habit.id]?.[day];
        if (!state && habit.schedule?.type === 'weekly_frequency') continue;
        const completed = isHabitCompletedOnDate(habit, habitHistory, day);
        const outcome = state?.status === 'skipped' ? 'skipped'
          : completed ? (state?.isMinimumVersion ? 'met minimum' : 'met')
          : state ? 'logged, target unmet' : 'no log';
        const value = typeof state?.value === 'number' && Number.isFinite(state.value)
          ? ` (${state.value} ${entries.unit})` : '';
        entries.days.push(`${day} ${outcome}${value}`);
      }
    } else if (habits.length) {
      for (const habit of getHabitsScheduledForDate(habits, habitHistory, day, todayId)) {
        let entries = habitLinesById.get(habit.id);
        if (!entries) {
          entries = { habit, lifecycleStatus: habit.archivedAt ? 'archived' : 'active', days: [], unit: getHabitTargetBounds(habit).unit };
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
  }
  const habitLines = [...habitLinesById.values()].map(({ habit, lifecycleStatus, days }) => {
    const lifecycleTag = includeWholeTruth && lifecycleStatus !== 'active'
      ? ` · [${lifecycleStatus.toUpperCase()}]`
      : '';
    const weekly = habit.schedule?.type === 'weekly_frequency' ? ` · target ${Math.max(1, habit.schedule.targetCount ?? 1)} per week` : '';
    const target = habit.type !== 'checkmark' ? ` · ${getHabitTargetLabel(habit)}` : '';
    return `- ${quoted(habit.name)}${lifecycleTag}${weekly}${target} · ${days.length ? days.join(' | ') : 'no recorded outcomes in this period'}`;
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

  const dayTimingLines = includeWholeTruth
    ? dayRecords
      .filter((r) => inRange(r.dateId))
      .sort((a, b) => a.dateId.localeCompare(b.dateId))
      .map((r) => {
        const startC = clockOf(r.startedAt);
        const endC = clockOf(r.endedAt);
        const startVar = formatVarianceLabel(r.startVarianceMinutes, r.startStatus);
        const endVar = formatVarianceLabel(r.endVarianceMinutes, r.endStatus);
        const parts: string[] = [`- ${r.dateId} · status ${r.status}`];
        if (startC) parts.push(`started ${startC}${r.expectedStartTime ? ` (expected ${r.expectedStartTime}${startVar ? `, ${startVar}` : ''})` : ''}`);
        if (endC) parts.push(`closed ${endC}${r.expectedEndTime ? ` (expected ${r.expectedEndTime}${endVar ? `, ${endVar}` : ''})` : ''}`);
        if (r.reopenedAt) parts.push('reopened after closure');
        if (r.dateId < todayId && r.status === 'open') parts.push('left unclosed');
        if (includeNotes && r.intentionsForTomorrow?.trim()) parts.push(`closure intention ${quoted(r.intentionsForTomorrow)}`);
        return parts.join(' · ');
      })
    : [];

  const plannedScheduleLines = includeWholeTruth
    ? window.dayIds
      .filter((day) => day <= todayId && allDayHabitsMap[day])
      .map((day) => {
        const blocks = allDayHabitsMap[day].segments.filter((s) => !s.isDefaultSleep);
        if (blocks.length === 0) return '';
        const list = blocks
          .sort((a, b) => a.startTime.localeCompare(b.startTime))
          .map((s) => `${s.startTime}-${s.endTime} ${quoted(s.name)}${s.isLogged ? ' [logged]' : ''}`)
          .join(', ');
        return `- ${day} (${blocks.length} planned blocks): ${list}`;
      })
      .filter(Boolean)
    : [];

  const sessionNoteLines = includeWholeTruth || includeNotes
    ? focusSessions
      .filter((s) => focusSecondsWithin(s, windowStartMs, windowEndMs) > 0 && Boolean(s.notes?.trim() || s.distractions?.length))
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
      .slice(-20)
      .map((s) => {
        const day = activityDateId(new Date(s.startedAt), dayBoundaryHour);
        const parts = [`- ${day} ${clockOf(s.startedAt) ?? ''} · ${quoted(s.taskTitle || s.subject || 'Focus')}`];
        if (s.notes?.trim()) parts.push(`notes ${quoted(s.notes)}`);
        if (s.distractions?.length) parts.push(`distractions ${quoted(s.distractions.join('; '))}`);
        return parts.join(' · ');
      })
    : [];

  return {
    tasks: taskLines,
    dailyPriorities: dailyPriorityLines,
    trashedTasks: trashedTaskLines,
    movedTasks: movedTaskLines,
    habits: habitLines,
    goals: goalLines,
    dayTimings: dayTimingLines,
    plannedSchedules: plannedScheduleLines,
    sessionNotes: sessionNoteLines,
  };
}
