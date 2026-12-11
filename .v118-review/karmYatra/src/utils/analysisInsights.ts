import type { AnalysisTelemetrySnapshot } from '@/utils/analysisTelemetry';
import { formatDurationSeconds } from '@/utils/focusTime';

export interface EvidenceInsight {
  id: 'focus' | 'tasks' | 'habits' | 'ratings' | 'coverage';
  title: string;
  observation: string;
  evidence: string;
  coverage: string;
  confidence: string;
  interpretation: string;
  experiment?: string;
}

export interface AnalysisInsights {
  directionSummary: string;
  cards: EvidenceInsight[];
}

function signedPoints(current: number, baseline: number): string {
  const delta = current - baseline;
  return `${delta > 0 ? '+' : ''}${delta} percentage points`;
}

function compareDirection(current: number | null, baseline: number | null, unit: 'points' | 'time'): string | null {
  if (current === null || baseline === null) return null;
  const delta = current - baseline;
  if (Math.abs(delta) < (unit === 'points' ? 3 : 60 * 60)) return 'about level with your baseline';
  return unit === 'points'
    ? `${delta > 0 ? 'higher' : 'lower'} than your baseline by ${Math.abs(delta)} percentage points`
    : `${delta > 0 ? 'higher' : 'lower'} than your baseline by ${formatDurationSeconds(Math.abs(delta))}`;
}

function confidence(current: number, baseline: number, threshold: number, label: string): string {
  if (current >= threshold && baseline >= threshold) {
    return `Exploratory comparison · both periods meet the sample guide of at least ${threshold} ${label}; this does not show cause.`;
  }
  return `Limited sample · ${current} current and ${baseline} baseline ${label}; treat this as descriptive until both periods have at least ${threshold} ${label}.`;
}

export function buildAnalysisInsights(telemetry: AnalysisTelemetrySnapshot): AnalysisInsights {
  const { window, kpis, baseline, deltas, tasks, habits, reflections } = telemetry;
  const directionParts: string[] = [];
  const focusDirection = compareDirection(kpis.focusSeconds, baseline.focusSeconds, 'time');
  const taskDirection = compareDirection(kpis.taskCompletionRate, baseline.taskCompletionRate, 'points');
  const habitDirection = compareDirection(kpis.habitAdherenceRate, baseline.habitAdherenceRate, 'points');
  if (focusDirection && (kpis.sessionsCount > 0 || baseline.samples.focusSessions > 0)) directionParts.push(`tracked focus is ${focusDirection}`);
  if (taskDirection && (kpis.tasksPlanned > 0 || baseline.samples.plannedTasks > 0)) directionParts.push(`task completion is ${taskDirection}`);
  if (habitDirection && (kpis.habitScheduled > 0 || baseline.samples.habitOpportunities > 0)) directionParts.push(`habit completion is ${habitDirection}`);

  const directionSummary = directionParts.length
    ? `${directionParts.slice(0, 2).join('; ')}. These are personal period comparisons, not explanations of why the numbers changed.`
    : 'There is not enough comparable activity yet to describe a direction. The overview below still shows the records available for this period.';

  const cards: EvidenceInsight[] = [];
  if (kpis.sessionsCount > 0 || baseline.samples.focusSessions > 0) {
    const focusDelta = deltas.focusSecondsDelta;
    const focusChangeLabel = focusDelta === 0
      ? 'unchanged from your personal baseline'
      : `${focusDelta > 0 ? 'up' : 'down'} ${formatDurationSeconds(Math.abs(focusDelta))} from your personal baseline`;
    cards.push({
      id: 'focus',
      title: 'Tracked focus',
      observation: `${formatDurationSeconds(kpis.focusSeconds)} across ${kpis.sessionsCount} sessions, ${focusChangeLabel}.`,
      evidence: `Selected ${window.startDateId}–${window.endDateId}: ${formatDurationSeconds(kpis.focusSeconds)}, ${kpis.sessionsCount} sessions. Baseline ${window.baselineStartDateId}–${window.baselineEndDateId}: ${formatDurationSeconds(baseline.focusSeconds)}, ${baseline.samples.focusSessions} sessions.`,
      coverage: `${kpis.sessionsCount} current / ${baseline.samples.focusSessions} baseline sessions.`,
      confidence: confidence(kpis.sessionsCount, baseline.samples.focusSessions, 3, 'sessions per period'),
      interpretation: 'This compares recorded focus time. It does not explain the change or show whether more time improved your day.',
      experiment: 'For the next 7 activity days, note the planned start time before your first focus block and whether it began near that time.',
    });
  }

  if (kpis.tasksPlanned > 0 || baseline.samples.plannedTasks > 0) {
    const currentRate = kpis.taskCompletionRate;
    const baselineRate = baseline.taskCompletionRate;
    cards.push({
      id: 'tasks',
      title: 'Planning and follow-through',
      observation: currentRate === null || baselineRate === null
        ? `Recorded ${kpis.tasksCompleted} of ${kpis.tasksPlanned} planned tasks in the selected period.`
        : `Task completion was ${currentRate}% vs ${baselineRate}% in your personal baseline (${signedPoints(currentRate, baselineRate)}).`,
      evidence: `Selected period: ${kpis.tasksCompleted}/${kpis.tasksPlanned} finished. Baseline: ${baseline.taskCompletionRate === null ? 'no planned tasks' : `${baseline.taskCompletionRate}% across ${baseline.samples.plannedTasks} planned tasks`}.`,
      coverage: `${kpis.tasksPlanned} current / ${baseline.samples.plannedTasks} baseline planned tasks.`,
      confidence: confidence(kpis.tasksPlanned, baseline.samples.plannedTasks, 5, 'planned tasks'),
      interpretation: 'This is a count ratio. It does not account for task size, difficulty, or importance.',
      experiment: 'For the next 5 planned tasks, record the estimate before starting and the actual time after finishing; compare the gaps without changing the estimate mid-task.',
    });
  }

  if (kpis.habitScheduled > 0 || baseline.samples.habitOpportunities > 0) {
    const currentRate = kpis.habitAdherenceRate;
    const baselineRate = baseline.habitAdherenceRate;
    cards.push({
      id: 'habits',
      title: 'Scheduled habit consistency',
      observation: currentRate === null || baselineRate === null
        ? `${kpis.habitCompleted} completions across ${kpis.habitScheduled} scheduled opportunities.`
        : `Habit completion was ${currentRate}% vs ${baselineRate}% in your personal baseline (${signedPoints(currentRate, baselineRate)}).`,
      evidence: `Selected period: ${kpis.habitCompleted}/${kpis.habitScheduled} opportunities. Baseline: ${baseline.habitAdherenceRate === null ? 'no scheduled opportunities' : `${baseline.habitAdherenceRate}% across ${baseline.samples.habitOpportunities} opportunities`}.`,
      coverage: `${kpis.habitScheduled} current / ${baseline.samples.habitOpportunities} baseline opportunities.`,
      confidence: confidence(kpis.habitScheduled, baseline.samples.habitOpportunities, 5, 'scheduled opportunities'),
      interpretation: 'A completion rate describes logged habit outcomes; it does not show that a habit caused changes in focus or ratings.',
      experiment: 'Choose one useful habit and keep its schedule steady for the next 7 activity days; review whether the routine felt workable.',
    });
  }

  if (kpis.avgDayRating !== null || baseline.avgDayRating !== null) {
    const current = kpis.avgDayRating;
    const previous = baseline.avgDayRating;
    cards.push({
      id: 'ratings',
      title: 'Your day ratings',
      observation: current === null || previous === null
        ? `Average rating: ${current ?? 'not available'} across ${reflections.ratedDaysCount} rated days.`
        : `Your average day rating was ${current}/5 vs ${previous}/5 in your personal baseline.`,
      evidence: `Selected period: ${current === null ? 'no rated days' : `${current}/5 across ${reflections.ratedDaysCount} rated days`}. Baseline: ${previous === null ? 'no rated days' : `${previous}/5 across ${baseline.samples.ratedDays} rated days`}.`,
      coverage: `${reflections.ratedDaysCount} current / ${baseline.samples.ratedDays} baseline rated days.`,
      confidence: confidence(reflections.ratedDaysCount, baseline.samples.ratedDays, 3, 'rated days'),
      interpretation: 'Ratings are your own recorded assessments. Missing ratings are not treated as low ratings.',
      experiment: 'If useful, add a short note beside your next few ratings about what shaped the score; compare those notes with the rating trend.',
    });
  }

  return {
    directionSummary,
    cards: cards.length ? cards.slice(0, 3) : [{
      id: 'coverage',
      title: 'Build a useful baseline',
      observation: 'There are not enough records in this period and its comparison window to make a reliable personal comparison yet.',
      evidence: `Selected ${window.startDateId}–${window.endDateId}; baseline ${window.baselineStartDateId}–${window.baselineEndDateId}.`,
      coverage: `${window.dayCount} selected activity days; only records entered in the app are counted.`,
      confidence: 'Limited sample.',
      interpretation: 'Sparse or missing records are unknowns, not evidence that no activity happened.',
      experiment: 'Keep logging the activities that matter to you. Revisit the comparison after a few weeks of representative records.',
    }],
  };
}
