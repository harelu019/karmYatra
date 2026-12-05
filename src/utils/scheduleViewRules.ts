import type { SegmentTask } from '@/types/tasks';

export type ScheduleViewMode = 'day' | 'week' | 'month';
export type WeekTimelineFilter = 'planned' | 'both' | 'logged';

export interface ScheduleLayerVisibility {
  showPlan: boolean;
  showLogged: boolean;
  showMonthRecorded: boolean;
  showForecast: boolean;
}

/**
 * Resolves which calendar layers render across Quick Schedule, Day, Week, and Month views.
 * - Quick Schedule and Month view never show logged focus/break sessions.
 * - Week view hides logged sessions by default ('planned'), and lets users opt into 'both' or 'logged' only.
 * - Full Day view obeys `showRecorded` unless docked side-panel occupies space.
 */
export function resolveScheduleLayerVisibility(options: {
  viewMode: ScheduleViewMode;
  quick: boolean;
  showRecorded: boolean;
  hasSidePanel: boolean;
  weekTimelineFilter: WeekTimelineFilter;
}): ScheduleLayerVisibility {
  const { viewMode, quick, showRecorded, hasSidePanel, weekTimelineFilter } = options;

  if (viewMode === 'month') {
    return {
      showPlan: true,
      showLogged: false,
      showMonthRecorded: false,
      showForecast: false,
    };
  }

  if (viewMode === 'week') {
    return {
      showPlan: weekTimelineFilter !== 'logged',
      showLogged: !quick && weekTimelineFilter !== 'planned',
      showMonthRecorded: false,
      showForecast: false,
    };
  }

  const dayShowsLogged = !quick && showRecorded && !hasSidePanel;
  return {
    showPlan: true,
    showLogged: dayShowsLogged,
    showMonthRecorded: false,
    showForecast: dayShowsLogged,
  };
}

/** Sorts Schedule Day's Tasks with unscheduled tasks first, then chronological scheduled times, then priority & title. */
export function compareScheduleTasksUnscheduledFirst(a: SegmentTask, b: SegmentTask): number {
  const aScheduled = Boolean(a.scheduledTime);
  const bScheduled = Boolean(b.scheduledTime);
  if (aScheduled !== bScheduled) {
    return aScheduled ? 1 : -1;
  }
  if (a.scheduledTime && b.scheduledTime) {
    const timeComp = a.scheduledTime.localeCompare(b.scheduledTime);
    if (timeComp !== 0) return timeComp;
  }
  return (a.priority ?? 4) - (b.priority ?? 4) || a.title.localeCompare(b.title);
}

export interface RecordedCapsuleLayout {
  /** Split column: left 63% planned lane, right 37% recorded capsule lane. */
  split: boolean;
  /** Render logged sessions as the single continuous capsule instead of overlapping tiles. */
  useCapsule: boolean;
  /** Span the recorded capsule lane across the full column when only logged sessions are shown. */
  capsuleFullWidth: boolean;
}

/** Resolve whether recorded activity renders in a split lane, full-width capsule, or falls back cleanly. */
export function resolveRecordedCapsuleLayout(options: {
  viewMode: ScheduleViewMode;
  quick: boolean;
  showPlan: boolean;
  showLogged: boolean;
  hasSidePanel: boolean;
  scheduleTimelineLayout: 'split' | 'single';
}): RecordedCapsuleLayout {
  const { viewMode, quick, showPlan, showLogged, hasSidePanel, scheduleTimelineLayout } = options;

  if (quick || viewMode === 'month') {
    return { split: false, useCapsule: false, capsuleFullWidth: false };
  }

  if (viewMode === 'week') {
    if (!showLogged) {
      return { split: false, useCapsule: false, capsuleFullWidth: false };
    }
    if (showPlan) {
      return { split: true, useCapsule: true, capsuleFullWidth: false };
    }
    return { split: false, useCapsule: true, capsuleFullWidth: true };
  }

  const split = !hasSidePanel && scheduleTimelineLayout === 'split';
  return {
    split,
    useCapsule: split && showLogged,
    capsuleFullWidth: false,
  };
}
