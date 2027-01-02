import type { AlertPolicyOverride } from '@/lib/alerts/policy';
import type { Timestamp } from '@/lib/dataStore';

export type TaskStatus = 'pending' | 'finished' | 'dropped';
export type TaskPriority = 1 | 2 | 3; // 1 = High, 2 = Medium, 3 = Low
export type TaskEstimateMode = 'manual' | 'sum_with_subtasks';

export interface TaskSubtask {
  id: string;
  title: string;
  completed: boolean;
}

export interface TaskRecurrence {
  type: 'daily' | 'weekdays' | 'specific_days' | 'interval';
  daysOfWeek?: number[]; // [0..6] (0 = Sunday, 1 = Monday, ..., 6 = Saturday)
  intervalDays?: number;
  parentSeriesId?: string;
  endsOnDate?: string | null;
  endsAfterOccurrences?: number | null;
  occurrenceCount?: number;
}

export type RecurrenceEditScope = 'occurrence' | 'future' | 'series';
export type TaskEditScope = RecurrenceEditScope | 'others';
export interface RecurrenceRuleChange {
  fromDate: string;
  rule: TaskRecurrence | null;
  /** The date used for cadence and occurrence limits. Older rules use fromDate. */
  anchorDate?: string;
  /** Past history at edit time is preserved; canceled future tasks stay canceled. */
  preserveBeforeDate?: string;
}

export interface RecurrenceFieldChange {
  fromDate: string;
  fields: Record<string, unknown>;
  /** An explicit scoped deadline is copied as entered. Legacy inherited deadlines follow the occurrence date. */
  deadlineIsAbsolute?: boolean;
}

export interface TaskTemplateSubtask {
  title: string;
  estimatedMinutes?: number;
  categoryId?: string;
  priority?: TaskPriority;
  subtasks?: TaskSubtask[];
  notes?: string;
}

export interface TaskTemplate {
  id: string;
  title: string;
  estimatedMinutes?: number;
  estimateMode?: TaskEstimateMode;
  categoryId?: string;
  priority?: TaskPriority;
  subtasks?: TaskSubtask[];
  linkedSubtasks?: TaskTemplateSubtask[];
  notes?: string;
  createdAt: string;
}

/** A task tied to a time segment or general day / inbox. Additive fields for Plan 2. */
export interface SegmentTask {
  id: string;
  segmentId: string;
  segmentName: string;
  /** "yyyy-MM-dd" day id. Older records may still contain the former Inbox marker until migrated. */
  dateId: string;
  title: string;
  status: TaskStatus;
  createdAt: Timestamp | string;
  updatedAt?: Timestamp | string;
  completedAt?: Timestamp | string | null;
  completionDates?: string[];
  /**
   * Set when this task was created for a future date and linked to a saved segment
   * template, so it can auto-attach to that day's matching segment once it arrives.
   * Cleared (left undefined) once resolved — either attached or given up as unlinked.
   */
  segmentTemplateId?: string;
  linkedTemplateId?: string;
  linkedTemplateName?: string;
  /** True once a future task's segment link has been resolved (attached or left general) for its day. */
  resolved?: boolean;
  /** How many minutes this task is expected to take (own/buffer duration when summing with subtasks). */
  estimatedMinutes?: number;
  /** Whether a root parent task uses its own manual estimate or adds linked subtask estimates on top. */
  estimateMode?: TaskEstimateMode;
  /** Optional task notes (supporting task-level notes in addition to session notes). */
  notes?: string;

  // ── Plan 2 Additions ──────────────────────────────────────────────────
  /** Category link (from shared categories) */
  categoryId?: string;
  /** Priority level: 1 (High), 2 (Medium), 3 (Low) */
  priority?: TaskPriority;
  /** Due date (when it must be done) distinct from dateId (scheduled day) */
  dueDate?: string;
  /** Optional checklist / inline subtasks */
  subtasks?: TaskSubtask[];
  /** Optional parent task id when nested as a lossless subtask under another task. */
  parentTaskId?: string;
  /** Optional tags */
  tags?: string[];
  /** Optional outcome link to a goal. */
  goalId?: string;
  /** Flag for undated inbox tasks */
  isInbox?: boolean;
  /** Focus time spent on this task in minutes (derived or synced from Focus sessions) */
  actualMinutes?: number;
  /** Recurrence rule for recurring tasks */
  recurrence?: TaskRecurrence;
  /** Original date of this occurrence; moving it must not shift the series. */
  recurrenceDateId?: string;
  /** Whether Day Closure's carry also leaves the destination's regular occurrence available. */
  recurrenceCarry?: 'replace' | 'keep';
  recurrenceSeriesId?: string;
  recurrenceException?: boolean;
  /** Fields explicitly customized on this occurrence. Empty means it has no field overrides. */
  recurrenceFieldOverrides?: (keyof SegmentTask)[];
  recurrenceRules?: RecurrenceRuleChange[];
  recurrenceFieldChanges?: RecurrenceFieldChange[];
  /** Slot dates (yyyy-MM-dd) permanently purged from this active series so projections never recreate them after hot-window eviction. */
  recurrencePurgedDates?: string[];
  /** Marks a direct child document as a repeating series template so hot queries keep it loaded regardless of age or completion. */
  isTemplateSubtask?: boolean;
  /** Inclusive yyyy-MM-dd start date from which a template subtask repeats onto series occurrences. */
  effectiveFromDate?: string;
  /** Exclusive yyyy-MM-dd end date from which a template subtask stops repeating (keeps earlier history intact). */
  endedFromDate?: string;
  /** Canonical ordering of a template subtask across repeating occurrences, separate from day-specific manual order. */
  templateOrder?: number;
  /** Template child ID that produced this occurrence subtask (`recsub_*`). */
  recurrenceSourceSubtaskId?: string;
  /** Template child IDs hidden/deleted on this specific parent occurrence only ("This day only"). */
  recurrenceSuppressedSubtaskIds?: string[];
  deletedAt?: string;
  purged?: boolean;
  lastTaskMutationId?: string;
  /** If created from a template, reference template id */
  templateId?: string;
  /** Custom display or drag order */
  order?: number;
  /** Optional local wall-clock start time (HH:mm) for calendar scheduling. */
  scheduledTime?: string;
  /** Explicit opt-in to a reminder before this task's scheduled start. */
  reminderEnabled?: boolean;
  /** Lead time for the task reminder, in minutes. */
  reminderMinutesBefore?: 5 | 15 | 30;
  alertPolicy?: AlertPolicyOverride;
  /** Eisenhower Matrix quadrant override */
  matrixQuadrant?: 'do_first' | 'schedule' | 'delegate' | 'eliminate';
  /** Day record attribution for analytics / day cycle */
  attributedDayId?: string;
  /** First scheduled dateId before the task was carried/moved to another day. */
  originalDateId?: string;
  /** Number of times this task was rescheduled across dates. */
  rescheduleCount?: number;
  /** Bounded move trail across dates for Flashback, Drilldown, and honest analysis. */
  moveHistory?: TaskMoveEntry[];
}

export interface TaskMoveEntry {
  from: string;
  to: string;
  at: string;
  reason?: 'manual' | 'day_closure' | 'bulk';
}

export type NewSegmentTask = Pick<SegmentTask, 'segmentId' | 'segmentName' | 'dateId' | 'title'> &
  Partial<
    Pick<
      SegmentTask,
      | 'linkedTemplateId'
      | 'linkedTemplateName'
      | 'estimatedMinutes'
      | 'estimateMode'
      | 'notes'
      | 'categoryId'
      | 'priority'
      | 'dueDate'
      | 'subtasks'
      | 'parentTaskId'
      | 'tags'
      | 'goalId'
      | 'isInbox'
      | 'recurrence'
      | 'templateId'
      | 'order'
      | 'matrixQuadrant'
      | 'attributedDayId'
      | 'scheduledTime'
      | 'reminderEnabled'
      | 'reminderMinutesBefore'
      | 'alertPolicy'
      | 'recurrenceSeriesId'
      | 'isTemplateSubtask'
      | 'effectiveFromDate'
      | 'endedFromDate'
      | 'templateOrder'
      | 'recurrenceSourceSubtaskId'
    >
  >;
