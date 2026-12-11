import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CssCollapse, CssPresence } from '@/components/ui/css-motion';
import {
  Check,
  ChevronDown,
  Copy,
  Loader2,
  Lock,
  Save,
  Sparkles,
  X,
} from 'lucide-react';
import { DateField } from '@/components/ui/date-field';
import { useAuth } from '@/context/AuthContext';
import { useCategories } from '@/hooks/useCategories';
import { useSettings } from '@/context/SettingsContext';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useAnalysisReports } from '@/hooks/useAnalysisReports';
import { useChillSessions } from '@/hooks/useChillSessions';
import { useDayChallenges } from '@/hooks/useDayChallenges';
import { useDayCycle } from '@/hooks/useDayCycle';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useGoals } from '@/hooks/useGoals';
import { useHabits } from '@/hooks/useHabits';
import { usePromises } from '@/hooks/usePromises';
import { usePromiseAccess } from '@/hooks/usePromiseAccess';
import { PINModal } from '@/components/PINModal';
import { useReflections } from '@/hooks/useReflections';
import { useTasks } from '@/hooks/useTasks';
import { useWeeklyReview } from '@/hooks/useWeeklyReview';
import { useCoreWhyNote } from '@/hooks/useCoreWhyNote';
import { collection, getDocs } from '@/lib/dataStore';
import { db } from '@/lib/firebase';
import { toast } from '@/lib/toast';
import type { HabitDefinition, TimeSegment } from '@/types/habits';
import type { AnalysisRangePreset, CoachingAnalysisFocus, CoachingOutputMode, CoachingPlan, CoachingResponseTone } from '@/types/reports';
import {
  computeAnalysisTelemetry,
  resolveAnalysisWindow,
  type AnalysisTelemetrySnapshot,
} from '@/utils/analysisTelemetry';
import { buildAnalysisChallengeDetails, buildAnalysisItemDetails, type DailyScheduleDocSummary } from '@/utils/analysisItemDetails';
import { coerceHabitDefinition } from '@/utils/habitNormalization';
import {
  generateCoachingPrompt,
  generateMemorySnapshot,
} from '@/utils/generateAnalysisPrompt';
import { extractCoachingPlanBlock, validateCoachingPlan } from '@/utils/coachingPlan';

const ANALYSIS_FOCI: Array<{ id: CoachingAnalysisFocus; label: string; hint: string }> = [
  { id: 'weekly_direction', label: 'Weekly direction', hint: 'Recent movement, personal baseline, and what to pay attention to next.' },
  { id: 'friction', label: 'Friction', hint: 'Interruptions, deferrals, estimates, and where plans meet resistance.' },
  { id: 'goal_alignment', label: 'Goal alignment', hint: 'How recorded time and follow-through line up with goals you chose to share.' },
];

const RESPONSE_TONES: Array<{ id: CoachingResponseTone; label: string }> = [
  { id: 'supportive', label: 'Supportive' },
  { id: 'candid', label: 'Candid' },
  { id: 'light_witty', label: 'Light / witty' },
];

const PRESET_OPTIONS: Array<{ id: AnalysisRangePreset; label: string }> = [
  { id: '7d', label: '7 Days' },
  { id: '7w', label: '7 Weeks' },
  { id: '30d', label: '30 Days' },
  { id: 'custom', label: 'Custom' },
];

export interface CoachingStudioPanelProps {
  initialPreset?: AnalysisRangePreset;
  initialCustomStart?: string;
  initialCustomEnd?: string;
  externalTelemetry?: AnalysisTelemetrySnapshot;
  onSavedAiResponse?: () => void;
  compact?: boolean;
  active?: boolean;
}

export function CoachingStudioPanel({
  initialPreset = '7d',
  initialCustomStart,
  initialCustomEnd,
  externalTelemetry,
  onSavedAiResponse,
  compact = false,
  active = true,
}: CoachingStudioPanelProps) {
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const { settings } = useSettings();
  const { todayId, boundaryHour } = useActivityDay();
  const { goals, loading: goalsLoading, error: goalsError } = useGoals();
  const { access: promiseAccess, unlocked: promisesUnlocked, error: promiseAccessError, retry: retryPromiseAccess } = usePromiseAccess();
  const { promises, loading: promisesLoading, error: promisesError } = usePromises({ enabled: promisesUnlocked });
  const { reflections, acquireFullHistory: acquireReflectionsHistory } = useReflections();
  const { sessions: focusSessions, acquireFullHistory: acquireFocusHistory } = useFocusSessions();
  const { sessions: chillSessions } = useChillSessions();
  const { allTasks, trashedTasks, getTasksForDates, loading: tasksLoading, error: tasksError, acquireFullHistory: acquireTasksHistory } = useTasks();
  useEffect(() => {
    if (!active) return;
    const leases = [acquireReflectionsHistory(), acquireFocusHistory(), acquireTasksHistory()];
    void Promise.all(leases.map((lease) => lease.promise));
    return () => leases.forEach((lease) => lease.release());
  }, [active, acquireReflectionsHistory, acquireFocusHistory, acquireTasksHistory]);
  const { savedHabits, allHabitRecords, historyLogs, loading: habitsLoading, error: habitsError, savedHabitsLoading, savedHabitsError } = useHabits();
  const { allReviews } = useWeeklyReview();
  const { dayRecords } = useDayCycle();
  const { allCategories } = useCategories();
  const { saveAiResponse } = useAnalysisReports();
  const { coreWhyNote, saveState: whySavedState, updateCoreWhyNote } = useCoreWhyNote();

  const [preset, setPreset] = useState<AnalysisRangePreset>(initialPreset);
  const [customStart, setCustomStart] = useState(initialCustomStart ?? '');
  const [customEnd, setCustomEnd] = useState(initialCustomEnd ?? '');
  const [analysisFoci, setAnalysisFoci] = useState<CoachingAnalysisFocus[]>(['weekly_direction']);
  const [responseTone, setResponseTone] = useState<CoachingResponseTone>('supportive');
  const [outputMode, setOutputMode] = useState<CoachingOutputMode>('short_conversation');
  const [freeformRequest, setFreeformRequest] = useState('');
  const [showCoreWhy, setShowCoreWhy] = useState(false);
  const [includeCoreWhyNote, setIncludeCoreWhyNote] = useState(false);
  const [showPromisePin, setShowPromisePin] = useState(false);
  const [pendingSelectAllAfterUnlock, setPendingSelectAllAfterUnlock] = useState(false);

  const [includeFocus, setIncludeFocus] = useState(true);
  const [includeChill, setIncludeChill] = useState(true);
  const [includeHabits, setIncludeHabits] = useState(true);
  const [includeTasks, setIncludeTasks] = useState(true);
  const [includeGoals, setIncludeGoals] = useState(true);
  const [includeReflections, setIncludeReflections] = useState(true);
  const [includeWeeklyReviews, setIncludeWeeklyReviews] = useState(false);
  const [includePromises, setIncludePromises] = useState(false);
  const [includeChallenges, setIncludeChallenges] = useState(false);
  const [includeItemDetails, setIncludeItemDetails] = useState(false);
  const [includeItemNotes, setIncludeItemNotes] = useState(false);
  const [includeWholeTruth, setIncludeWholeTruth] = useState(false);
  const [includeVerbatimReflections, setIncludeVerbatimReflections] = useState(false);
  const [verbatimScope, setVerbatimScope] = useState<'recent_14' | 'all'>('recent_14');
  const [dailyScheduleCache, setDailyScheduleCache] = useState<{
    uid: string;
    data: Record<string, DailyScheduleDocSummary>;
  } | null>(null);
  const [loadingSchedules, setLoadingSchedules] = useState(false);

  const [copied, setCopied] = useState(false);
  const [copiedCard, setCopiedCard] = useState(false);
  const [showPasteBack, setShowPasteBack] = useState(false);
  const [providerLabel, setProviderLabel] = useState<string>('Claude');
  const [responseTitle, setResponseTitle] = useState('');
  const [aiResponse, setAiResponse] = useState('');
  const [planDraft, setPlanDraft] = useState<CoachingPlan | null>(null);
  const [savingResponse, setSavingResponse] = useState(false);
  const [savedResponse, setSavedResponse] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setPreset(initialPreset);
  }, [initialPreset]);

  useEffect(() => {
    if (initialCustomStart) setCustomStart(initialCustomStart);
    if (initialCustomEnd) setCustomEnd(initialCustomEnd);
  }, [initialCustomStart, initialCustomEnd]);

  const promisesLocked = !promisesUnlocked;

  useEffect(() => {
    if (!promisesUnlocked) setIncludePromises(false);
    else setShowPromisePin(false);
  }, [promisesUnlocked]);

  useEffect(() => {
    if (!pendingSelectAllAfterUnlock) return;
    if (promiseAccessError) {
      setPendingSelectAllAfterUnlock(false);
      return;
    }
    if (promiseAccess.kind === 'locked') {
      setShowPromisePin(true);
      return;
    }
    if (promisesUnlocked) {
      setIncludePromises(true);
      setPendingSelectAllAfterUnlock(false);
    }
  }, [pendingSelectAllAfterUnlock, promiseAccess.kind, promiseAccessError, promisesUnlocked]);
  const planExtraction = useMemo(() => extractCoachingPlanBlock(aiResponse), [aiResponse]);
  const planDraftValidation = useMemo(
    () => planDraft ? validateCoachingPlan(planDraft) : null,
    [planDraft],
  );

  useEffect(() => {
    setPlanDraft(planExtraction.kind === 'valid' ? planExtraction.plan : null);
  }, [planExtraction]);

  useEffect(() => {
    if (!includeWholeTruth || !uid) return;
    if (dailyScheduleCache?.uid === uid) return;
    let cancelled = false;
    setLoadingSchedules(true);
    getDocs(collection(db, 'users', uid, 'dailyHabits'))
      .then((snap) => {
        if (cancelled) return;
        const map: Record<string, DailyScheduleDocSummary> = {};
        snap.docs.forEach((docSnap) => {
          const raw = docSnap.data() as { segments?: TimeSegment[]; allDayHabits?: unknown[] };
          const segments = Array.isArray(raw.segments) ? raw.segments : [];
          const allDayHabits: HabitDefinition[] = [];
          if (Array.isArray(raw.allDayHabits)) {
            raw.allDayHabits.forEach((item) => {
              const coerced = coerceHabitDefinition(item);
              if (coerced) allDayHabits.push(coerced);
            });
          }
          map[docSnap.id] = { segments, allDayHabits };
        });
        setDailyScheduleCache({ uid, data: map });
      })
      .catch(() => {
        if (!cancelled) setDailyScheduleCache({ uid, data: {} });
      })
      .finally(() => {
        if (!cancelled) setLoadingSchedules(false);
      });
    return () => {
      cancelled = true;
    };
  }, [includeWholeTruth, uid, dailyScheduleCache?.uid]);

  const allDayHabitsMap = useMemo(
    () => (dailyScheduleCache?.uid === uid ? dailyScheduleCache.data : {}),
    [dailyScheduleCache, uid],
  );

  const telemetry = useMemo(() => {
    if (
      externalTelemetry &&
      externalTelemetry.window.preset === preset &&
      (preset !== 'custom' ||
        (externalTelemetry.window.startDateId === customStart && externalTelemetry.window.endDateId === customEnd))
    ) {
      return externalTelemetry;
    }
    const window = resolveAnalysisWindow({
      preset,
      todayId,
      weekStartsOn: settings.weekStartsOn,
      customStart,
      customEnd,
    });
    return computeAnalysisTelemetry({
      window,
      todayId,
      dayBoundaryHour: boundaryHour,
      weekStartsOn: settings.weekStartsOn,
      focusSessions,
      chillSessions,
      tasks: allTasks,
      trashedTasks,
      habits: savedHabits,
      allHabitRecords,
      habitHistory: historyLogs,
      goals,
      reflections,
      weeklyReviews: allReviews,
      dayRecords,
      categories: allCategories,
    });
  }, [
    externalTelemetry,
    preset,
    todayId,
    settings.weekStartsOn,
    customStart,
    customEnd,
    boundaryHour,
    focusSessions,
    chillSessions,
    allTasks,
    trashedTasks,
    savedHabits,
    allHabitRecords,
    historyLogs,
    goals,
    reflections,
    allReviews,
    dayRecords,
    allCategories,
  ]);

  const detailedExport = includeItemDetails && (includeTasks || includeHabits || includeGoals || includeFocus || includeWholeTruth);
  const challengeResults = useDayChallenges(telemetry.window.startDateId, telemetry.window.endDateId, includeChallenges);
  const challengeDetails = useMemo(() => includeChallenges && !challengeResults.loading && !challengeResults.error
    ? buildAnalysisChallengeDetails(challengeResults.challenges, includeItemNotes) : undefined,
  [includeChallenges, challengeResults.loading, challengeResults.error, challengeResults.challenges, includeItemNotes]);
  const canIncludeNotes = (detailedExport && (includeTasks || includeGoals || includeFocus || includeWholeTruth)) || includeChallenges;
  const itemDetailsLoading = detailedExport && (
    (includeTasks && tasksLoading) ||
    (includeHabits && (habitsLoading || savedHabitsLoading)) ||
    (includeGoals && goalsLoading) ||
    (includeWholeTruth && loadingSchedules)
  );
  const itemDetailsError = detailedExport && (
    (includeTasks && tasksError) || (includeHabits && (habitsError || savedHabitsError)) || (includeGoals && goalsError)
  );
  const itemDetails = useMemo(() => detailedExport && !itemDetailsLoading && !itemDetailsError
    ? buildAnalysisItemDetails({
      window: telemetry.window,
      todayId,
      dayBoundaryHour: boundaryHour,
      tasks: includeTasks ? getTasksForDates(telemetry.window.dayIds) : [],
      trashedTasks: includeTasks && includeWholeTruth ? trashedTasks : [],
      habits: includeHabits ? savedHabits : [],
      allHabitRecords: includeHabits && includeWholeTruth ? allHabitRecords : {},
      allDayHabitsMap: includeWholeTruth ? allDayHabitsMap : {},
      habitHistory: historyLogs,
      goals: includeGoals ? goals : [],
      // Day-start priority outcomes need their saved day records and task-attributed
      // focus time even when the user has unchecked the separate Focus summary.
      dayRecords: includeTasks ? dayRecords : [],
      focusSessions: includeTasks ? focusSessions : [],
      categories: includeTasks ? allCategories : [],
      includeGoalLinks: includeGoals,
      includeNotes: includeItemNotes,
      includeWholeTruth,
    }) : undefined, [
      detailedExport, itemDetailsLoading, itemDetailsError, telemetry.window, todayId, boundaryHour,
      includeTasks, getTasksForDates, trashedTasks, includeWholeTruth, includeHabits, savedHabits,
      allHabitRecords, allDayHabitsMap, historyLogs, includeGoals, goals, dayRecords, includeFocus,
      focusSessions, allCategories, includeItemNotes,
    ]);

  const hasAnySignal = useMemo(() => {
    return (
      Boolean(itemDetails && (
        itemDetails.tasks.length ||
        itemDetails.dailyPriorities?.length ||
        itemDetails.trashedTasks?.length ||
        itemDetails.movedTasks?.length ||
        itemDetails.habits.length ||
        itemDetails.goals.length ||
        itemDetails.dayTimings?.length ||
        itemDetails.plannedSchedules?.length ||
        itemDetails.sessionNotes?.length
      )) ||
      Boolean(challengeDetails?.length) ||
      (includeFocus && telemetry.kpis.focusSeconds > 0) ||
      (includeChill && telemetry.kpis.chillSeconds > 0) ||
      (includeHabits && (telemetry.habits.scheduledOpportunities > 0 || (includeWholeTruth && telemetry.habits.deletedHistoricalCount > 0))) ||
      (includeTasks && (telemetry.tasks.planned > 0 || (includeWholeTruth && (telemetry.tasks.trashedInWindowCount > 0 || telemetry.tasks.movedAwayInWindowCount > 0)))) ||
      (includeGoals && (telemetry.goals.activeCount > 0 || (includeWholeTruth && (telemetry.goals.brokenCount > 0 || telemetry.goals.archivedCount > 0)))) ||
      (includeReflections && telemetry.reflections.daysJournaled > 0) ||
      (includeWeeklyReviews && telemetry.reflections.weeklyReviewsInWindow.length > 0) ||
      (includeWholeTruth && telemetry.dayDiscipline.recordedDaysCount > 0) ||
      (includePromises && !promisesLocked && (includeWholeTruth ? promises.length > 0 : promises.some((p) => p.status === 'active')))
    );
  }, [
    itemDetails,
    challengeDetails,
    telemetry,
    includeFocus,
    includeChill,
    includeHabits,
    includeTasks,
    includeGoals,
    includeReflections,
    includeWeeklyReviews,
    includeWholeTruth,
    includePromises,
    promisesLocked,
    promises,
  ]);

  const prompt = useMemo(() => {
    return generateCoachingPrompt({
      telemetry,
      goals,
      promises,
      analysisFoci,
      responseTone,
      outputMode,
      freeformRequest,
      coreWhyNote: includeCoreWhyNote ? coreWhyNote : '',
      includeFocus,
      includeChill,
      includeHabits,
      includeTasks,
      includeGoals,
      includeReflections,
      includeWeeklyReviews,
      includePromises: includePromises && !promisesLocked,
      itemDetails,
      challengeDetails,
      includeItemNotes: detailedExport && includeItemNotes,
      includeWholeTruth,
      includeVerbatimReflections,
      verbatimReflectionLimit: verbatimScope,
    });
  }, [
    telemetry,
    goals,
    promises,
    analysisFoci,
    responseTone,
    outputMode,
    freeformRequest,
    includeCoreWhyNote,
    coreWhyNote,
    includeFocus,
    includeChill,
    includeHabits,
    includeTasks,
    includeGoals,
    includeReflections,
    includeWeeklyReviews,
    includePromises,
    promisesLocked,
    itemDetails,
    challengeDetails,
    detailedExport,
    includeItemNotes,
    includeWholeTruth,
    includeVerbatimReflections,
    verbatimScope,
  ]);

  const promptWordCount = useMemo(() => prompt.trim().split(/\s+/).filter(Boolean).length, [prompt]);
  const promiseDataNeeded = includePromises && promisesUnlocked;
  const previewLoading = itemDetailsLoading || challengeResults.loading || (promiseDataNeeded && promisesLoading);
  const previewError = itemDetailsError || challengeResults.error || (promiseDataNeeded && Boolean(promisesError));
  const promptReady = hasAnySignal && !previewLoading && !previewError;
  const reportTooLarge = useMemo(() => {
    if (!showPasteBack || !aiResponse.trim()) return false;
    const estimatedRecord = {
      weekId: `${preset}-${telemetry.window.endDateId}`,
      weekRange: telemetry.window.label,
      preset,
      rangeStart: telemetry.window.startDateId,
      rangeEnd: telemetry.window.endDateId,
      baselineStart: telemetry.window.baselineStartDateId,
      baselineEnd: telemetry.window.baselineEndDateId,
      ...(analysisFoci[0] ? { analysisFocus: analysisFoci[0] } : {}),
      analysisFoci,
      responseTone,
      outputMode,
      freeformRequest: freeformRequest.trim(),
      promptVersion: 'coaching-review-v1',
      providerLabel,
      title: responseTitle.trim(),
      entryCount: telemetry.reflections.daysJournaled,
      generatedPrompt: prompt,
      aiResponse,
      plan: planDraftValidation?.kind === 'valid' ? planDraftValidation.plan : undefined,
      planStatus: planDraftValidation?.kind === 'valid' ? 'active' : undefined,
    };
    // Keep a margin below Firestore's document limit for storage metadata and future fields.
    return new TextEncoder().encode(JSON.stringify(estimatedRecord)).length > 900_000;
  }, [showPasteBack, aiResponse, preset, telemetry, analysisFoci, responseTone, outputMode, freeformRequest, providerLabel, responseTitle, prompt, planDraftValidation]);

  async function handleCopy() {
    if (!promptReady) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      toast.success('Coaching prompt copied to clipboard.');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      promptRef.current?.select();
    }
  }

  async function handleCopyContextCard() {
    try {
      const card = generateMemorySnapshot({ telemetry, goals, coreWhyNote });
      await navigator.clipboard.writeText(card);
      setCopiedCard(true);
      toast.success('Personal Context Card copied — ready to seed your AI agent.');
      window.setTimeout(() => setCopiedCard(false), 2400);
    } catch {
      toast.error('Clipboard copy unavailable.');
    }
  }

  async function handleSaveResponse() {
    if (!aiResponse.trim() || !uid || !promptReady || reportTooLarge) return;
    const checkedPlan = planDraftValidation;
    if (checkedPlan?.kind === 'invalid') {
      toast.error(`Fix or remove the plan before saving: ${checkedPlan.message}`);
      return;
    }
    setSavingResponse(true);
    try {
      const focusLabel = analysisFoci.length
        ? analysisFoci.map(focus => ANALYSIS_FOCI.find((item) => item.id === focus)?.label).filter(Boolean).join(' + ')
        : 'Balanced overview';
      const defaultTitle = `${providerLabel} ${focusLabel} — ${telemetry.window.label}`;
      await saveAiResponse({
        weekId: `${preset}-${telemetry.window.endDateId}`,
        weekRange: telemetry.window.label,
        preset,
        rangeStart: telemetry.window.startDateId,
        rangeEnd: telemetry.window.endDateId,
        baselineStart: telemetry.window.baselineStartDateId,
        baselineEnd: telemetry.window.baselineEndDateId,
        ...(analysisFoci[0] ? { analysisFocus: analysisFoci[0] } : {}),
        analysisFoci,
        responseTone,
        outputMode,
        ...(freeformRequest.trim() ? { freeformRequest: freeformRequest.trim() } : {}),
        promptVersion: 'coaching-review-v1',
        providerLabel,
        title: responseTitle.trim() || defaultTitle,
        entryCount: telemetry.reflections.daysJournaled,
        generatedPrompt: prompt,
        aiResponse,
        ...(checkedPlan?.kind === 'valid' ? { plan: checkedPlan.plan, planStatus: 'active' as const } : {}),
      });
      setSavedResponse(true);
      setAiResponse('');
      setResponseTitle('');
      setPlanDraft(null);
      toast.success('AI coaching response saved to Reports.');
      onSavedAiResponse?.();
      window.setTimeout(() => setSavedResponse(false), 2400);
    } catch (err) {
      console.error('[CoachingStudioPanel] Failed saving AI response:', err);
      toast.error('Could not save AI response.');
    } finally {
      setSavingResponse(false);
    }
  }

  function updatePlanList(field: 'actionSteps' | 'successSignals' | 'evidenceReferences', text: string) {
    setPlanDraft((current) => current ? {
      ...current,
      [field]: text.split('\n').map(item => item.trim()).filter(Boolean),
    } : current);
  }

  function toggleAnalysisFocus(focus: CoachingAnalysisFocus) {
    setAnalysisFoci(current => current.includes(focus)
      ? current.filter(item => item !== focus)
      : [...current, focus]);
  }

  function selectAllPromptData() {
    setIncludeFocus(true);
    setIncludeChill(true);
    setIncludeHabits(true);
    setIncludeTasks(true);
    setIncludeGoals(true);
    setIncludeReflections(true);
    setIncludeWeeklyReviews(true);
    setIncludeChallenges(true);
    setIncludeVerbatimReflections(true);
    setVerbatimScope('all');
    setIncludeItemDetails(true);
    setIncludeItemNotes(true);
    setIncludeWholeTruth(true);
    setIncludeCoreWhyNote(Boolean(coreWhyNote.trim()));
    if (promisesUnlocked) {
      setIncludePromises(true);
      setPendingSelectAllAfterUnlock(false);
    } else {
      setIncludePromises(false);
      setPendingSelectAllAfterUnlock(!promiseAccessError);
    }
  }

  function clearAllPromptData() {
    setIncludeFocus(false);
    setIncludeChill(false);
    setIncludeHabits(false);
    setIncludeTasks(false);
    setIncludeGoals(false);
    setIncludeReflections(false);
    setIncludeWeeklyReviews(false);
    setIncludeChallenges(false);
    setIncludeVerbatimReflections(false);
    setIncludePromises(false);
    setIncludeItemDetails(false);
    setIncludeItemNotes(false);
    setIncludeWholeTruth(false);
    setIncludeCoreWhyNote(false);
    setPendingSelectAllAfterUnlock(false);
    setShowPromisePin(false);
  }

  function closePromisePin() {
    setShowPromisePin(false);
    setPendingSelectAllAfterUnlock(false);
  }

  const activeGoalsCount = goals.filter((g) => g.status === 'active').length;
  const activePromisesCount = promises.filter((p) => p.status === 'active').length;

  return (
    <div className="flex flex-col gap-4">
      <section aria-labelledby="coaching-range-title" className="rounded-2xl border border-border/60 bg-muted/15 p-4">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 id="coaching-range-title" className="text-sm font-semibold text-foreground">Choose the time window</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">The report and copied prompt use the same selected dates and personal baseline.</p>
          </div>
          <span className="rounded-full border border-border/60 bg-card px-2.5 py-1 font-mono text-[11px] tabular-nums text-foreground">
            {telemetry.window.label} · {telemetry.window.dayCount} days
          </span>
        </div>
        <div role="group" aria-label="Coaching data window" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {PRESET_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={preset === opt.id}
              onClick={() => setPreset(opt.id)}
              className={`ui-control min-h-10 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-[background-color,border-color,color,transform] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 active:scale-[.985] ${
                preset === opt.id
                  ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                  : 'border-border/70 bg-card text-muted-foreground hover:border-primary/35 hover:text-foreground'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {preset === 'custom' && (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              <span>Start date</span>
              <DateField value={customStart || telemetry.window.startDateId} max={todayId}
                onChange={(e) => setCustomStart(e.target.value)} aria-label="Custom start date"
                className="h-10 py-2 text-sm font-mono" />
            </label>
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              <span>End date</span>
              <DateField value={customEnd || telemetry.window.endDateId} max={todayId}
                onChange={(e) => setCustomEnd(e.target.value)} aria-label="Custom end date"
                className="h-10 py-2 text-sm font-mono" />
            </label>
          </div>
        )}
      </section>

      <section aria-labelledby="coaching-focus-title" className="space-y-4 rounded-2xl border border-border/60 bg-muted/15 p-4">
        <div>
          <h3 id="coaching-focus-title" className="text-sm font-semibold text-foreground">What should the coach focus on?</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">Choose any combination of lenses. Clear them all for a balanced overview.</p>
        </div>
        <fieldset>
          <legend className="sr-only">Choose one or more analysis focus areas</legend>
          <div role="group" aria-label="Analysis focus areas" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {ANALYSIS_FOCI.map((item) => (
              <button key={item.id} type="button" aria-pressed={analysisFoci.includes(item.id)}
                onClick={() => toggleAnalysisFocus(item.id)}
                className={`ui-control min-h-[4.75rem] rounded-xl border px-3.5 py-3 text-left transition-[background-color,border-color,box-shadow,color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${analysisFoci.includes(item.id)
                  ? 'border-primary bg-primary/10 text-foreground shadow-[inset_0_0_0_1px_hsl(var(--primary)/.2)]'
                  : 'border-border/70 bg-card text-muted-foreground hover:border-primary/35 hover:text-foreground'}`}>
                <span className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{item.label}</span>
                  <span aria-hidden="true" className={`flex size-4 shrink-0 items-center justify-center rounded border ${analysisFoci.includes(item.id) ? 'border-primary bg-primary text-primary-foreground' : 'border-border/80 bg-background/70'}`}>
                    {analysisFoci.includes(item.id) && <Check className="size-3" />}
                  </span>
                </span>
                <span className="mt-1 block text-xs leading-relaxed">{item.hint}</span>
              </button>
            ))}
          </div>
        </fieldset>
        {analysisFoci.length === 0 && <p className="rounded-lg border border-border/60 bg-card/50 px-3 py-2 text-xs text-muted-foreground">Balanced overview selected because no specific focus lens is active.</p>}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <fieldset>
            <legend className="mb-2 text-xs font-semibold text-foreground">Response tone</legend>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-border/60 bg-card/60 p-1">
              {RESPONSE_TONES.map((item) => (
                <button key={item.id} type="button" aria-pressed={responseTone === item.id}
                  onClick={() => setResponseTone(item.id)}
                  className={`min-h-9 rounded-lg px-2 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${responseTone === item.id ? 'bg-primary/15 text-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'}`}>
                  {item.label}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-xs font-semibold text-foreground">Response format</legend>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-border/60 bg-card/60 p-1">
              {([
                ['short_conversation', 'Short conversation'],
                ['full_report', 'Full report'],
              ] as const).map(([value, label]) => (
                <button key={value} type="button" aria-pressed={outputMode === value}
                  onClick={() => setOutputMode(value)}
                  className={`min-h-9 rounded-lg px-2 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${outputMode === value ? 'bg-primary/15 text-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'}`}>
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
        </div>
        <label className="block space-y-1.5 text-xs font-medium text-foreground">
          <span>Anything else the coach should consider? <span className="font-normal text-muted-foreground">Optional</span></span>
          <textarea value={freeformRequest} onChange={(event) => setFreeformRequest(event.target.value.slice(0, 500))}
            maxLength={500} rows={2} placeholder="Add one question, constraint, or situation to keep in mind."
            className="w-full resize-y rounded-xl border border-border/70 bg-card px-3 py-2.5 text-sm font-normal leading-relaxed text-foreground placeholder:text-muted-foreground/80 focus:outline-none focus:ring-2 focus:ring-primary/50" />
          <span className="block text-right text-[11px] font-normal text-muted-foreground">{freeformRequest.length}/500</span>
        </label>
      </section>

      {/* Optional, locally saved personal context */}
      <div className="overflow-hidden rounded-2xl border border-border/60 bg-card/55">
        <button
          type="button"
          onClick={() => setShowCoreWhy((v) => !v)}
          aria-expanded={showCoreWhy}
          className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60"
        >
          <div className="min-w-0">
            <span className="block text-sm font-semibold text-foreground">Personal Core Why <span className="font-normal text-muted-foreground">· optional</span></span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {coreWhyNote.trim()
                ? includeCoreWhyNote ? 'Included in this prompt' : 'Saved privately · excluded from prompts'
                : 'Add a short note about what matters to you. It stays private by default.'}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {whySavedState === 'saving' && <span className="text-xs text-muted-foreground">Saving…</span>}
            {whySavedState === 'saved' && <span className="text-xs text-emerald-700 dark:text-emerald-300">Saved</span>}
            <span className="text-xs font-semibold text-primary">{showCoreWhy ? 'Close' : coreWhyNote.trim() ? 'Edit note' : 'Add note'}</span>
            <ChevronDown aria-hidden="true" className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${showCoreWhy ? 'rotate-180' : ''}`} />
          </div>
        </button>

        <CssCollapse open={showCoreWhy}>
          <div className="space-y-3 border-t border-border/50 px-4 py-4">
            <p className="text-xs leading-relaxed text-muted-foreground">
              This note is saved in your workspace. It will only be copied to an external AI if you explicitly include it below.
            </p>
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-border/60 bg-background/60 px-3 py-2.5 text-sm text-foreground">
              <input type="checkbox" checked={includeCoreWhyNote} disabled={!coreWhyNote.trim()} onChange={event => setIncludeCoreWhyNote(event.target.checked)} className="size-4 shrink-0 accent-primary disabled:opacity-40" />
              <span>Include this note in the copied prompt</span>
            </label>
            <textarea
              value={coreWhyNote}
              onChange={(e) => updateCoreWhyNote(e.target.value)}
              rows={2}
              placeholder="What are you working toward, and why does it matter to you?"
              aria-label="Personal Core Why and Identity Note"
              className="w-full resize-y rounded-xl border border-border/70 bg-background px-3 py-2.5 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground/80 focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
          </div>
        </CssCollapse>
      </div>

      <section aria-labelledby="coaching-data-title" className="space-y-4 rounded-2xl border border-border/60 bg-muted/15 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 id="coaching-data-title" className="text-sm font-semibold text-foreground">Choose what to include</h3>
            <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-muted-foreground">Select all includes journal text and saved personal context. PIN-protected promises are added only after you unlock them.</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button type="button" onClick={selectAllPromptData} className="min-h-9 rounded-lg border border-primary/35 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">Select all</button>
            <button type="button" onClick={clearAllPromptData} className="min-h-9 rounded-lg border border-border/70 bg-card px-3 py-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">Clear all</button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {([
            { title: 'Focus sessions', description: 'Time, ratings, and logged distractions', count: telemetry.kpis.sessionsCount, checked: includeFocus, set: setIncludeFocus },
            { title: 'Breaks & recovery', description: 'Recorded break sessions and time', count: telemetry.chill.sessionsCount, checked: includeChill, set: setIncludeChill },
            { title: 'Habits', description: 'Scheduled and completed habit records', count: telemetry.habits.perHabit.length, checked: includeHabits, set: setIncludeHabits },
            { title: 'Tasks & estimates', description: 'Planned, finished, deferred, and estimates', count: telemetry.tasks.planned, checked: includeTasks, set: setIncludeTasks },
            { title: 'Goals', description: 'Goals selected for this review', count: activeGoalsCount, checked: includeGoals, set: setIncludeGoals },
            { title: 'Reflection summary', description: 'Journal cadence and ratings; text stays off', count: telemetry.reflections.daysJournaled, checked: includeReflections, set: (checked: boolean) => {
              setIncludeReflections(checked);
              if (!checked) setIncludeVerbatimReflections(false);
            } },
            { title: 'Daily challenges', description: 'Challenges and recorded outcomes', count: challengeResults.loading ? '…' : challengeResults.error ? '!' : challengeResults.challenges.length, checked: includeChallenges, set: setIncludeChallenges },
          ] as const).map((item) => (
            <label key={item.title} className={`flex min-h-[4.5rem] cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 transition-[background-color,border-color] duration-150 ${item.checked ? 'border-primary/35 bg-primary/5' : 'border-border/60 bg-card/60 hover:border-primary/25'}`}>
              <input type="checkbox" checked={item.checked} onChange={(event) => item.set(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-primary" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold leading-tight text-foreground">{item.title}</span>
                <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{item.description}</span>
              </span>
              <span className="shrink-0 rounded-md bg-muted/70 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">{item.count}</span>
            </label>
          ))}
        </div>

        <div className="space-y-2 border-t border-border/60 pt-3">
          <details className="group rounded-xl border border-border/60 bg-card/55">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-3.5 py-3 text-sm font-semibold text-foreground outline-none transition-colors hover:bg-muted/35 focus-visible:ring-2 focus-visible:ring-primary/60">
              <span>Sensitive and private context</span>
              <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
            </summary>
            <div className="space-y-3 border-t border-border/50 p-3.5">
              <p className="text-xs leading-relaxed text-muted-foreground">These items may contain personal text or commitments. Nothing is shared until you copy the prompt.</p>
              <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                <div className="rounded-xl border border-border/60 bg-background/55 p-3">
                  <label className={`flex items-start gap-2.5 text-sm ${includeReflections ? 'cursor-pointer text-foreground' : 'cursor-not-allowed text-muted-foreground'}`}>
                    <input type="checkbox" checked={includeVerbatimReflections} disabled={!includeReflections} onChange={(event) => setIncludeVerbatimReflections(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-primary disabled:opacity-40" />
                    <span><span className="block font-semibold">Include journal text</span><span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">Off by default. The reflection summary above contains counts and ratings only.</span></span>
                  </label>
                  {includeVerbatimReflections && telemetry.reflections.entriesInWindow.length > 14 && (
                    <div role="group" aria-label="Journal text date range" className="mt-3 flex flex-wrap gap-1.5 pl-6">
                      {([
                        ['recent_14', 'Recent 14 days'],
                        ['all', `All ${telemetry.reflections.entriesInWindow.length} entries`],
                      ] as const).map(([value, label]) => (
                        <button key={value} type="button" aria-pressed={verbatimScope === value} onClick={() => setVerbatimScope(value)}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${verbatimScope === value ? 'border-primary/40 bg-primary/10 text-foreground' : 'border-border/60 text-muted-foreground hover:text-foreground'}`}>
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <label className="flex min-h-[4.5rem] cursor-pointer items-start gap-2.5 rounded-xl border border-border/60 bg-background/55 p-3 text-sm text-foreground">
                  <input type="checkbox" checked={includeWeeklyReviews} onChange={(event) => setIncludeWeeklyReviews(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-primary" />
                  <span className="min-w-0 flex-1"><span className="block font-semibold">Weekly review text</span><span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">Include {telemetry.reflections.weeklyReviewsInWindow.length} review {telemetry.reflections.weeklyReviewsInWindow.length === 1 ? 'entry' : 'entries'} from this period.</span></span>
                </label>
              </div>

              <div className="rounded-xl border border-border/60 bg-background/55 p-3.5">
                {promisesUnlocked ? (
                  <label className="flex cursor-pointer items-start gap-2.5 text-sm text-foreground">
                    <input type="checkbox" checked={includePromises} onChange={(event) => setIncludePromises(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-primary" />
                    <span className="min-w-0 flex-1"><span className="block font-semibold">Include my promises</span><span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">Unlocked for this session. {includeWholeTruth ? `${promises.length} total` : `${activePromisesCount} active`} {includeWholeTruth ? 'commitments' : 'commitments'} available; select this only if you want them in the copied prompt.</span></span>
                    {includePromises && promisesLoading && <Loader2 aria-label="Loading promises" className="mt-0.5 size-4 shrink-0 animate-spin text-primary" />}
                  </label>
                ) : (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground">Promises are PIN-protected</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Unlock to choose whether your commitments are included. They remain excluded otherwise.</p>
                        {promiseAccessError && <p role="status" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{promiseAccessError}</p>}
                        {!promiseAccessError && promiseAccess.kind === 'pending' && <p role="status" className="mt-1 text-xs text-muted-foreground">Checking Promise security…</p>}
                      </div>
                    </div>
                    {promiseAccessError ? (
                      <button type="button" onClick={retryPromiseAccess} className="min-h-10 shrink-0 rounded-xl border border-border/70 bg-card px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted">Retry</button>
                    ) : promiseAccess.kind === 'locked' ? (
                      <button type="button" onClick={() => setShowPromisePin(true)} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-primary/35 bg-primary/10 px-3.5 py-2 text-xs font-semibold text-foreground transition-[background-color,border-color] hover:border-primary/60 hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
                        <Lock aria-hidden="true" className="size-3.5" /> Unlock with PIN
                      </button>
                    ) : null}
                  </div>
                )}
                {promisesUnlocked && promisesError && <p role="status" className="mt-2 text-xs text-amber-700 dark:text-amber-300">Promise records could not be loaded. Reopen the studio after reconnecting to try again.</p>}
              </div>
            </div>
          </details>

          <details className="group rounded-xl border border-border/60 bg-card/55">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-3.5 py-3 text-sm font-semibold text-foreground outline-none transition-colors hover:bg-muted/35 focus-visible:ring-2 focus-visible:ring-primary/60">
              <span>Supporting records and history</span>
              <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
            </summary>
            <div className="space-y-3 border-t border-border/50 p-3.5">
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border/60 bg-background/55 p-3 text-sm text-foreground">
                <input type="checkbox" checked={detailedExport} onChange={(event) => setIncludeItemDetails(event.target.checked)}
                  disabled={!includeTasks && !includeHabits && !includeGoals && !includeFocus && !includeWholeTruth} className="mt-0.5 size-4 shrink-0 accent-primary disabled:opacity-40" />
                <span><span className="block font-semibold">Include individual tasks, habits, and goals</span><span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">Adds selected records and day-start priority outcomes, including estimates and recorded focus time.</span></span>
              </label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className={`flex cursor-pointer items-start gap-2.5 rounded-xl border border-border/60 bg-background/55 p-3 text-sm ${canIncludeNotes ? 'text-foreground' : 'text-muted-foreground'}`}>
                  <input type="checkbox" checked={canIncludeNotes && includeItemNotes} onChange={(event) => setIncludeItemNotes(event.target.checked)} disabled={!canIncludeNotes} className="mt-0.5 size-4 shrink-0 accent-primary disabled:opacity-40" />
                  <span><span className="block font-semibold">Include notes and descriptions</span><span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">Only for selected individual records.</span></span>
                </label>
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border/60 bg-background/55 p-3 text-sm text-foreground">
                  <input type="checkbox" checked={includeWholeTruth} onChange={(event) => setIncludeWholeTruth(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-primary" />
                  <span><span className="block font-semibold">Include deeper history</span><span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">Adds moved or deleted tasks, archived habits and goals, and day timing and schedule context.</span></span>
                </label>
              </div>
            </div>
          </details>
        </div>
      </section>

      {/* Prompt preview and copy actions */}
      <section aria-labelledby="coaching-preview-title" className="space-y-3 rounded-2xl border border-border/60 bg-muted/15 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 id="coaching-preview-title" className="text-sm font-semibold text-foreground">Review your prompt</h3>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">This is the exact text that will be copied. Karmyatra does not send it to an AI service.</p>
          </div>
          {!previewLoading && !previewError && hasAnySignal && <span className="rounded-full border border-border/60 bg-card px-2.5 py-1 font-mono text-[11px] tabular-nums text-muted-foreground">{promptWordCount.toLocaleString()} words</span>}
        </div>

        {previewLoading || previewError ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border/70 bg-card px-4 py-5 text-sm text-foreground">
            <span role="status" className="leading-relaxed">{previewLoading ? 'Loading the selected records…' : promisesError && promiseDataNeeded ? 'Private promise data could not be loaded. Reopen the studio after reconnecting to try again.' : 'Some selected records could not be loaded.'}</span>
            {!previewLoading && challengeResults.error && <button type="button" onClick={challengeResults.reload} className="min-h-9 rounded-lg px-2 text-xs font-semibold text-primary hover:bg-primary/10">Retry challenges</button>}
          </div>
        ) : !hasAnySignal ? (
          <div className="flex min-h-36 flex-col items-center justify-center rounded-xl border border-dashed border-border/70 bg-card/60 p-6 text-center">
            <Sparkles aria-hidden="true" className="mb-2 h-6 w-6 text-muted-foreground/60" />
            <p className="text-sm font-semibold text-foreground">No recorded signals in this window</p>
            <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">Choose a wider date range or include a data category with saved activity.</p>
          </div>
        ) : (
          <>
            <textarea ref={promptRef} readOnly value={prompt} aria-label="Generated AI coaching prompt"
              className={`w-full resize-y rounded-xl border border-border/70 bg-background/80 px-3.5 py-3 font-mono text-xs leading-relaxed text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 ${compact ? 'h-48' : 'h-60 sm:h-72'}`} />
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>{telemetry.window.startDateId}–{telemetry.window.endDateId} · baseline {telemetry.window.baselineStartDateId}–{telemetry.window.baselineEndDateId}</span>
              <span className="font-mono tabular-nums">{prompt.length.toLocaleString()} characters</span>
            </div>
          </>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1.5fr)_minmax(12rem,1fr)]">
          <button type="button" onClick={handleCopy} disabled={!promptReady}
            className="ui-control flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition-[background-color,transform,box-shadow] duration-150 hover:bg-primary/90 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 active:scale-[.99] disabled:cursor-not-allowed disabled:opacity-45">
            {copied ? <Check aria-hidden="true" className="h-4 w-4" /> : <Copy aria-hidden="true" className="h-4 w-4" />}
            <span>{copied ? 'Copied — ready to paste' : 'Copy coaching prompt'}</span>
          </button>
          <button type="button" onClick={() => void handleCopyContextCard()}
            title="Copy a compact summary of your personal context for a new AI conversation"
            className="ui-control flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border/70 bg-card px-4 py-2.5 text-sm font-semibold text-foreground transition-[background-color,border-color,transform] duration-150 hover:border-primary/30 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 active:scale-[.99]">
            {copiedCard ? <Check aria-hidden="true" className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> : <Copy aria-hidden="true" className="h-4 w-4 text-primary" />}
            <span>{copiedCard ? 'Context card copied' : 'Copy context card'}</span>
          </button>
        </div>
      </section>

      {/* Paste-Back & Save AI Coaching Guidance */}
      <div className="overflow-hidden rounded-xl border border-border/70 bg-card/50">
        <button
          type="button"
          onClick={() => setShowPasteBack((v) => !v)}
          aria-expanded={showPasteBack}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold text-foreground transition-colors hover:bg-muted/40"
        >
          <span>Paste & Archive a Coaching Review</span>
          <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${showPasteBack ? 'rotate-180' : ''}`} />
        </button>

        <CssCollapse open={showPasteBack}>
          <div className="space-y-3 border-t border-border/60 p-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                type="text"
                value={responseTitle}
                onChange={(e) => setResponseTitle(e.target.value)}
                placeholder={`Title (e.g. 7-Week Reset Plan)`}
                className="sm:col-span-2 rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
              <select
                value={providerLabel}
                onChange={(e) => setProviderLabel(e.target.value)}
                aria-label="AI provider used"
                className="rounded-lg border border-border bg-background px-2.5 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              >
                <option value="Claude">Claude</option>
                <option value="ChatGPT">ChatGPT</option>
                <option value="Gemini">Gemini</option>
                <option value="Perplexity">Perplexity</option>
                <option value="Other AI">Other AI</option>
              </select>
            </div>

            <textarea
              value={aiResponse}
              onChange={(e) => {
                setAiResponse(e.target.value);
                if (savedResponse) setSavedResponse(false);
              }}
              placeholder="Paste the AI coach's full guidance here to keep it alongside your saved reports..."
              rows={6}
              className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2.5 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            />

            {planExtraction.kind === 'valid' && planDraft && (
              <section aria-labelledby="coaching-plan-preview-title" className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-3.5">
                <div>
                  <h4 id="coaching-plan-preview-title" className="text-xs font-semibold text-foreground">Review the extracted plan</h4>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">This editable plan is stored separately. The original AI response above is preserved as pasted.</p>
                </div>
                <label className="block space-y-1 text-[11px] font-medium text-muted-foreground">
                  <span>Plan title</span>
                  <input maxLength={120} value={planDraft.title} onChange={event => setPlanDraft(current => current ? { ...current, title: event.target.value } : current)} className="w-full rounded-lg border border-border/60 bg-background px-2.5 py-2 text-xs text-foreground" />
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {([
                    ['start', 'Start date'], ['end', 'End date'], ['reviewDate', 'Review date'],
                  ] as const).map(([field, label]) => (
                    <label key={field} className="space-y-1 text-[11px] font-medium text-muted-foreground">
                      <span>{label}</span>
                      <input type="date" value={field === 'reviewDate' ? planDraft.reviewDate : planDraft.planDates[field]} onChange={event => setPlanDraft(current => current ? (field === 'reviewDate' ? { ...current, reviewDate: event.target.value } : { ...current, planDates: { ...current.planDates, [field]: event.target.value } }) : current)} className="w-full rounded-lg border border-border/60 bg-background px-2.5 py-2 text-xs text-foreground" />
                    </label>
                  ))}
                </div>
                <label className="block space-y-1 text-[11px] font-medium text-muted-foreground">
                  <span>Goal</span>
                  <textarea maxLength={500} rows={2} value={planDraft.goal} onChange={event => setPlanDraft(current => current ? { ...current, goal: event.target.value } : current)} className="w-full resize-y rounded-lg border border-border/60 bg-background px-2.5 py-2 text-xs text-foreground" />
                </label>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="block space-y-1 text-[11px] font-medium text-muted-foreground">
                    <span>Action steps <span className="font-normal">(one per line, up to 3)</span></span>
                    <textarea rows={3} value={planDraft.actionSteps.join('\n')} onChange={event => updatePlanList('actionSteps', event.target.value)} className="w-full resize-y rounded-lg border border-border/60 bg-background px-2.5 py-2 text-xs text-foreground" />
                  </label>
                  <label className="block space-y-1 text-[11px] font-medium text-muted-foreground">
                    <span>Success signals <span className="font-normal">(one per line, up to 3)</span></span>
                    <textarea rows={3} value={planDraft.successSignals.join('\n')} onChange={event => updatePlanList('successSignals', event.target.value)} className="w-full resize-y rounded-lg border border-border/60 bg-background px-2.5 py-2 text-xs text-foreground" />
                  </label>
                </div>
                <label className="block space-y-1 text-[11px] font-medium text-muted-foreground">
                  <span>Low-capacity fallback</span>
                  <textarea maxLength={300} rows={2} value={planDraft.fallback} onChange={event => setPlanDraft(current => current ? { ...current, fallback: event.target.value } : current)} className="w-full resize-y rounded-lg border border-border/60 bg-background px-2.5 py-2 text-xs text-foreground" />
                </label>
                <label className="block space-y-1 text-[11px] font-medium text-muted-foreground">
                  <span>Evidence references <span className="font-normal">(optional, one per line, up to 8)</span></span>
                  <textarea rows={2} value={planDraft.evidenceReferences.join('\n')} onChange={event => updatePlanList('evidenceReferences', event.target.value)} className="w-full resize-y rounded-lg border border-border/60 bg-background px-2.5 py-2 text-xs text-foreground" />
                </label>
                {planDraftValidation?.kind === 'invalid' && <p role="alert" className="text-[11px] text-rose-600 dark:text-rose-400">{planDraftValidation.message}</p>}
              </section>
            )}
            {planExtraction.kind === 'invalid' && <p role="status" className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">Plan not imported: {planExtraction.message} The complete response is still available to save; you can add a plan later in Reports.</p>}
            {planExtraction.kind === 'none' && <p className="text-[11px] leading-relaxed text-muted-foreground">No structured plan found. The full response can still be saved, and a plan can be added later in Reports.</p>}

            <div className="flex items-center justify-between gap-3">
              <p className="text-[11px] text-muted-foreground" role={reportTooLarge ? 'status' : undefined}>
                {reportTooLarge ? 'This Coaching Review exceeds the archive size limit. Use a shorter range or remove details to save it.' : 'Save the original response and any reviewed plan to your workspace archive.'}
              </p>
              <button
                type="button"
                onClick={handleSaveResponse}
                disabled={!aiResponse.trim() || !promptReady || reportTooLarge || savingResponse}
                className="ui-control flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {savingResponse ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : savedResponse ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>{savedResponse ? 'Saved!' : 'Save Coaching Review'}</span>
              </button>
            </div>
          </div>
        </CssCollapse>
      </div>
      {showPromisePin && promiseAccess.kind === 'locked' && (
        <PINModal key={promiseAccess.hash} mode="verify" isOpen onClose={closePromisePin} onVerifiedForView={() => setShowPromisePin(false)} />
      )}
    </div>
  );
}

interface AnalysisPromptModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPreset?: AnalysisRangePreset;
  initialCustomStart?: string;
  initialCustomEnd?: string;
  externalTelemetry?: AnalysisTelemetrySnapshot;
  onSavedAiResponse?: () => void;
}

export function AnalysisPromptModal({
  isOpen,
  onClose,
  initialPreset = '7d',
  initialCustomStart,
  initialCustomEnd,
  externalTelemetry,
  onSavedAiResponse,
}: AnalysisPromptModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <CssPresence open={isOpen}>
      {(state) => (
        <>
          <div
            data-state={state}
            className="ui-presence-fade fixed inset-0 z-50 bg-black/70 surface-tint"
            onClick={onClose}
          />

          <div
            data-state={state}
            role="dialog"
            aria-modal="true"
            aria-label="AI Coaching Prompt Studio"
            className="ui-presence-surface app-popup-surface fixed inset-2 z-50 flex flex-col overflow-hidden rounded-2xl border border-border/70 bg-card shadow-2xl sm:inset-auto sm:left-1/2 sm:top-1/2 sm:max-h-[86dvh] sm:w-[calc(100%-3rem)] sm:max-w-3xl sm:-translate-x-1/2 sm:-translate-y-1/2"
          >
            <div className="flex shrink-0 items-start justify-between gap-4 border-b border-border/70 px-4 py-4 sm:px-6 sm:py-5">
              <div className="min-w-0">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Sparkles aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <h2 className="text-base font-semibold tracking-tight text-foreground sm:text-lg">AI Coaching Prompt</h2>
                </div>
                <p className="mt-2 max-w-3xl text-xs leading-relaxed text-muted-foreground sm:ml-11 sm:text-sm">
                  Build an evidence-based review, choose exactly what to share, then copy it to the AI service you prefer.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close studio"
                className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border/60 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 scrollbar-thin sm:px-5 sm:py-4">
              <CoachingStudioPanel
                active={isOpen}
                initialPreset={initialPreset}
                initialCustomStart={initialCustomStart}
                initialCustomEnd={initialCustomEnd}
                externalTelemetry={externalTelemetry}
                onSavedAiResponse={onSavedAiResponse}
              />
            </div>

            <div className="shrink-0 border-t border-border/70 bg-muted/10 px-4 py-3 text-center text-xs text-muted-foreground sm:px-6">
              Nothing is sent automatically. Review the prompt, then choose when and where to copy it.
            </div>
          </div>
        </>
      )}
    </CssPresence>,
    document.body,
  );
}
