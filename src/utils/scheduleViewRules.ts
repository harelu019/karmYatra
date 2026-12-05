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
    return a.scheduledTime.localeCompare(b.scheduledTime);
  }
  return 0;
}

export interface ScheduleLayerVisibilityOptions {
  viewMode: ScheduleViewMode;
  quick?: boolean;
  showRecorded?: boolean;
  hasSidePanel?: boolean;
  weekTimelineFilter?: WeekTimelineFilter;
}

export interface ScheduleLayerVisibility {
  showPlan: boolean;
  showLogged: boolean;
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
  } = options;

  if (viewMode === 'week') {
    return {
      showPlan: weekTimelineFilter === 'planned' || weekTimelineFilter === 'both',
      showLogged: weekTimelineFilter === 'logged' || weekTimelineFilter === 'both',
      showForecast: false,
    };
  }

  return {
    showPlan: true,
    showLogged: Boolean(showRecorded),
    showForecast: !quick && !hasSidePanel,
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
  const { viewMode, showPlan, showLogged, scheduleTimelineLayout } = options;

  if (!showLogged) {
    return { split: false, useCapsule: false, capsuleFullWidth: false };
  }
  if (!showPlan) {
    return { split: false, useCapsule: true, capsuleFullWidth: true };
  }
  if (viewMode === 'day' && scheduleTimelineLayout === 'split') {
    return { split: true, useCapsule: false, capsuleFullWidth: false };
  }
  return { split: false, useCapsule: true, capsuleFullWidth: false };
}
