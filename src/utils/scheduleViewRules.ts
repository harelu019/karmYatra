import type { SegmentTask } from '@/types/tasks';

export type ScheduleViewMode = 'day' | 'week' | 'month';
export type WeekTimelineFilter = 'planned' | 'both' | 'logged';

export function compareScheduleTasksUnscheduledFirst(a: SegmentTask, b: SegmentTask): number {
  const aScheduled = Boolean(a.scheduledTime);
  const bScheduled = Boolean(b.scheduledTime);
  if (aScheduled !== bScheduled) {
    return aScheduled ? 1 : -1;
  }
  if (a.scheduledTime && b.scheduledTime) {
    const byTime = a.scheduledTime.localeCompare(b.scheduledTime);
    if (byTime !== 0) return byTime;
  }
  const byPriority = (a.priority ?? 4) - (b.priority ?? 4);
  if (byPriority !== 0) return byPriority;
  return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
}

export interface ScheduleLayerVisibilityOptions {
  viewMode: ScheduleViewMode;
  quick?: boolean;
  showRecorded?: boolean;
  hasSidePanel?: boolean;
  weekTimelineFilter?: WeekTimelineFilter;
  mobileLane?: 'planned' | 'recorded';
}

export interface ScheduleLayerVisibility {
  showPlan: boolean;
  showLogged: boolean;
  showMonthRecorded: boolean;
  showForecast: boolean;
}

export function resolveScheduleLayerVisibility(
  options: ScheduleLayerVisibilityOptions,
): ScheduleLayerVisibility {
  const {
    viewMode,
    quick = false,
    showRecorded = false,
    hasSidePanel = false,
    weekTimelineFilter = 'planned',
    mobileLane,
  } = options;

  if (quick) {
    return { showPlan: true, showLogged: false, showMonthRecorded: false, showForecast: false };
  }

  if (viewMode === 'month') {
    return { showPlan: true, showLogged: false, showMonthRecorded: false, showForecast: false };
  }

  // On narrow screens, show either Planned or Recorded at full width instead of cramming both lanes side-by-side.
  if (mobileLane === 'planned') {
    return { showPlan: true, showLogged: false, showMonthRecorded: false, showForecast: viewMode === 'day' && !hasSidePanel };
  }
  if (mobileLane === 'recorded') {
    return { showPlan: false, showLogged: true, showMonthRecorded: false, showForecast: false };
  }

  if (viewMode === 'week') {
    return {
      showPlan: weekTimelineFilter === 'planned' || weekTimelineFilter === 'both',
      showLogged: weekTimelineFilter === 'logged' || weekTimelineFilter === 'both',
      showMonthRecorded: false,
      showForecast: false,
    };
  }

  return {
    showPlan: true,
    showLogged: Boolean(showRecorded) && !hasSidePanel,
    showMonthRecorded: false,
    showForecast: !hasSidePanel,
  };
}

export interface RecordedCapsuleLayoutOptions {
  viewMode: ScheduleViewMode;
  quick?: boolean;
  showPlan: boolean;
  showLogged: boolean;
  hasSidePanel?: boolean;
  scheduleTimelineLayout?: string;
}

export interface RecordedCapsuleLayout {
  split: boolean;
  useCapsule: boolean;
  capsuleFullWidth: boolean;
}

export function resolveRecordedCapsuleLayout(
  options: RecordedCapsuleLayoutOptions,
): RecordedCapsuleLayout {
  const { viewMode, quick = false, showPlan, showLogged, scheduleTimelineLayout } = options;

  // The renderer mounts the recorded lane only for split or full-width modes.
  // Combined day/week views must keep split and capsule enabled together.
  if (quick || viewMode === 'month' || !showLogged) {
    return { split: false, useCapsule: false, capsuleFullWidth: false };
  }
  if (!showPlan) {
    return { split: false, useCapsule: true, capsuleFullWidth: true };
  }
  if (viewMode === 'week' || (viewMode === 'day' && scheduleTimelineLayout === 'split')) {
    return { split: true, useCapsule: true, capsuleFullWidth: false };
  }
  return { split: false, useCapsule: false, capsuleFullWidth: false };
}
