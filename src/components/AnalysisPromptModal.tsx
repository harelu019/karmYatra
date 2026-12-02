import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Loader2,
  Lock,
  Save,
  Sparkles,
  WifiOff,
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
import { useReflections } from '@/hooks/useReflections';
import { useTasks } from '@/hooks/useTasks';
import { useWeeklyReview } from '@/hooks/useWeeklyReview';
import { useCoreWhyNote } from '@/hooks/useCoreWhyNote';
import { collection, getDocs } from '@/lib/dataStore';
import { db } from '@/lib/firebase';
import { isDesktopApp } from '@/lib/platform/runtime';
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { toast } from '@/lib/toast';
import { collapseMotion, fadeMotion, surfaceMotion } from '@/lib/uiMotion';
import type { HabitDefinition, TimeSegment } from '@/types/habits';
import type { AnalysisRangePreset, AnalyticalCoachingStyle, BrutalTruthStyle, CoachingStyle } from '@/types/reports';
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
  isBrutalTruthStyle,
} from '@/utils/generateAnalysisPrompt';

const AI_SERVICES = [
  { name: 'Claude', url: 'https://claude.ai' },
  { name: 'ChatGPT', url: 'https://chatgpt.com' },
  { name: 'Gemini', url: 'https://gemini.google.com' },
  { name: 'Perplexity', url: 'https://www.perplexity.ai' },
] as const;

const ANALYTICAL_STYLES: Array<{ id: AnalyticalCoachingStyle; label: string; hint: string }> = [
  {
    id: 'balanced',
    label: 'Balanced Coach',
    hint: 'Patterns, friction, goal alignment, and 3 concrete next steps',
  },
  {
    id: 'friction',
    label: 'Friction Audit',
    hint: 'Distractions, estimate overruns, dropped tasks, and habit slips',
  },
  {
    id: 'course_correction',
    label: '7-Week Trajectory',
    hint: 'Multi-week momentum, keystone habits, and strategic cuts',
  },
];

const BRUTAL_STYLES: Array<{ id: BrutalTruthStyle; label: string; hint: string }> = [
  {
    id: 'brutal_ego_check',
    label: 'Ego-Check',
    hint: 'Hits ego hard on slipping discipline to spark drive; backs genuine grit',
  },
  {
    id: 'brutal_witty',
    label: 'Blunt & Witty',
    hint: 'Dry-humored roasting of excuses & procrastination, plus honest respect',
  },
  {
    id: 'brutal_tough_love',
    label: 'Tough Love',
    hint: 'Calm, unfiltered best-friend truth focused on self-respect & growth',
  },
];

const ALL_COACHING_STYLES = [...ANALYTICAL_STYLES, ...BRUTAL_STYLES];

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
}

export function CoachingStudioPanel({
  initialPreset = '7d',
  initialCustomStart,
  initialCustomEnd,
  externalTelemetry,
  onSavedAiResponse,
  compact = false,
}: CoachingStudioPanelProps) {
  const { user } = useAuth();
  const { isOnline } = useOnlineStatus();
  const uid = user?.uid ?? '';
  const { settings } = useSettings();
  const { todayId, boundaryHour } = useActivityDay();
  const { goals, loading: goalsLoading, error: goalsError } = useGoals();
  const { promises } = usePromises();
  const { access: promiseAccess, unlocked: promisesUnlocked } = usePromiseAccess();
  const { reflections } = useReflections();
  const { sessions: focusSessions } = useFocusSessions();
  const { sessions: chillSessions } = useChillSessions();
  const { allTasks, trashedTasks, getTasksForDates, loading: tasksLoading, error: tasksError } = useTasks();
  const { savedHabits, allHabitRecords, historyLogs, loading: habitsLoading, error: habitsError, savedHabitsLoading, savedHabitsError } = useHabits();
  const { allReviews } = useWeeklyReview();
  const { dayRecords } = useDayCycle();
  const { categories } = useCategories();
  const { saveAiResponse } = useAnalysisReports();
  const { coreWhyNote, saveState: whySavedState, updateCoreWhyNote } = useCoreWhyNote();

  const [preset, setPreset] = useState<AnalysisRangePreset>(initialPreset);
  const [customStart, setCustomStart] = useState(initialCustomStart ?? '');
  const [customEnd, setCustomEnd] = useState(initialCustomEnd ?? '');
  const [coachingStyle, setCoachingStyle] = useState<CoachingStyle>('balanced');
  const [lastAnalyticalStyle, setLastAnalyticalStyle] = useState<AnalyticalCoachingStyle>('balanced');
  const [lastBrutalStyle, setLastBrutalStyle] = useState<BrutalTruthStyle>('brutal_ego_check');
  const [showCoreWhy, setShowCoreWhy] = useState(false);

  const [includeFocus, setIncludeFocus] = useState(true);
  const [includeChill, setIncludeChill] = useState(true);
  const [includeHabits, setIncludeHabits] = useState(true);
  const [includeTasks, setIncludeTasks] = useState(true);
  const [includeGoals, setIncludeGoals] = useState(true);
  const [includeReflections, setIncludeReflections] = useState(true);
  const [includeWeeklyReviews, setIncludeWeeklyReviews] = useState(true);
  const [includePromises, setIncludePromises] = useState(false);
  const [includeChallenges, setIncludeChallenges] = useState(false);
  const [includeItemDetails, setIncludeItemDetails] = useState(false);
  const [includeItemNotes, setIncludeItemNotes] = useState(false);
  const [includeWholeTruth, setIncludeWholeTruth] = useState(false);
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
  const brutalMode = isBrutalTruthStyle(coachingStyle);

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
      categories,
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
    categories,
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
      dayRecords: includeWholeTruth ? dayRecords : [],
      focusSessions: includeFocus ? focusSessions : [],
      categories: includeTasks ? categories : [],
      includeGoalLinks: includeGoals,
      includeNotes: includeItemNotes,
      includeWholeTruth,
    }) : undefined, [
      detailedExport, itemDetailsLoading, itemDetailsError, telemetry.window, todayId, boundaryHour,
      includeTasks, getTasksForDates, trashedTasks, includeWholeTruth, includeHabits, savedHabits,
      allHabitRecords, allDayHabitsMap, historyLogs, includeGoals, goals, dayRecords, includeFocus,
      focusSessions, categories, includeItemNotes,
    ]);

  const hasAnySignal = useMemo(() => {
    return (
      Boolean(itemDetails && (
        itemDetails.tasks.length ||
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

  const isAbsoluteEverythingSelected =
    includeWholeTruth &&
    includeFocus &&
    includeChill &&
    includeHabits &&
    includeTasks &&
    includeGoals &&
    includeReflections &&
    includeWeeklyReviews &&
    includeChallenges &&
    includeItemDetails &&
    includeItemNotes &&
    verbatimScope === 'all' &&
    (promisesLocked || includePromises);

  function handleToggleAbsoluteEverything(checked: boolean) {
    if (checked) {
      setIncludeWholeTruth(true);
      setIncludeFocus(true);
      setIncludeChill(true);
      setIncludeHabits(true);
      setIncludeTasks(true);
      setIncludeGoals(true);
      setIncludeReflections(true);
      setIncludeWeeklyReviews(true);
      setIncludeChallenges(true);
      setIncludeItemDetails(true);
      setIncludeItemNotes(true);
      setVerbatimScope('all');
      if (!promisesLocked) setIncludePromises(true);
    } else {
      setIncludeWholeTruth(false);
    }
  }

  const prompt = useMemo(() => {
    return generateCoachingPrompt({
      telemetry,
      goals,
      promises,
      coachingStyle,
      coreWhyNote,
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
      verbatimReflectionLimit: verbatimScope,
    });
  }, [
    telemetry,
    goals,
    promises,
    coachingStyle,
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
    verbatimScope,
  ]);

  const promptWordCount = useMemo(() => prompt.trim().split(/\s+/).filter(Boolean).length, [prompt]);
  const previewLoading = itemDetailsLoading || challengeResults.loading;
  const previewError = itemDetailsError || challengeResults.error;
  const promptReady = hasAnySignal && !previewLoading && !previewError;
  const reportTooLarge = useMemo(() => {
    if (uid === LOCAL_WORKSPACE_UID || !showPasteBack || !aiResponse.trim() || prompt.length + aiResponse.length < 340_000) return false;
    // Leave room for the archive document's keys, title and date metadata.
    return new TextEncoder().encode(prompt + aiResponse.trim() + responseTitle.trim()).length > 1_040_000;
  }, [uid, showPasteBack, prompt, aiResponse, responseTitle]);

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

  async function handleProviderLink(event: MouseEvent<HTMLAnchorElement>, url: string, name: string) {
    if (!isOnline) {
      event.preventDefault();
      toast.warning(`You're offline. Your ${name} prompt can still be copied now and opened once connected.`);
      return;
    }
    setProviderLabel(name);
    if (!isDesktopApp()) return;
    event.preventDefault();
    try {
      const opener = window.__TAURI__?.opener;
      if (!opener) throw new Error('Desktop browser integration is unavailable.');
      await opener.openUrl(url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not open the AI provider');
    }
  }

  function handleSelectMode(nextBrutal: boolean) {
    if (nextBrutal) {
      setCoachingStyle(lastBrutalStyle);
    } else {
      setCoachingStyle(lastAnalyticalStyle);
    }
  }

  function handleSelectStyle(styleId: CoachingStyle) {
    setCoachingStyle(styleId);
    if (isBrutalTruthStyle(styleId)) {
      setLastBrutalStyle(styleId as BrutalTruthStyle);
    } else {
      setLastAnalyticalStyle(styleId as AnalyticalCoachingStyle);
    }
  }

  async function handleSaveResponse() {
    if (!aiResponse.trim() || !uid || !promptReady || reportTooLarge) return;
    setSavingResponse(true);
    try {
      const styleLabel = ALL_COACHING_STYLES.find((s) => s.id === coachingStyle)?.label ?? 'Coaching';
      const prefix = isBrutalTruthStyle(coachingStyle) ? `Brutal Truth (${styleLabel})` : styleLabel;
      const defaultTitle = `${providerLabel} ${prefix} — ${telemetry.window.label}`;
      await saveAiResponse({
        weekId: `${preset}-${telemetry.window.endDateId}`,
        weekRange: telemetry.window.label,
        preset,
        coachingStyle,
        providerLabel,
        title: responseTitle.trim() || defaultTitle,
        entryCount: telemetry.reflections.daysJournaled,
        generatedPrompt: prompt,
        aiResponse: aiResponse.trim(),
      });
      setSavedResponse(true);
      setAiResponse('');
      setResponseTitle('');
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

  const activeGoalsCount = goals.filter((g) => g.status === 'active').length;
  const activePromisesCount = promises.filter((p) => p.status === 'active').length;

  return (
    <div className="flex flex-col gap-4">
      {/* Range & Coaching Lens row */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-border/60 bg-muted/25 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Data Window
            </span>
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {telemetry.window.label} ({telemetry.window.dayCount}d)
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {PRESET_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPreset(opt.id)}
                className={`ui-control rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors ${
                  preset === opt.id
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border/60 bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {preset === 'custom' && (
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <DateField
                value={customStart || telemetry.window.startDateId}
                max={todayId}
                onChange={(e) => setCustomStart(e.target.value)}
                aria-label="Custom start date"
                className="h-8 py-1 text-xs font-mono"
              />
              <DateField
                value={customEnd || telemetry.window.endDateId}
                max={todayId}
                onChange={(e) => setCustomEnd(e.target.value)}
                aria-label="Custom end date"
                className="h-8 py-1 text-xs font-mono"
              />
            </div>
          )}
        </div>

        <div className="rounded-xl border border-border/60 bg-muted/25 p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Coaching Mode
            </span>
            <div role="tablist" aria-label="Prompt mode" className="inline-flex rounded-lg border border-border/60 bg-card p-0.5 text-[11px]">
              <button
                type="button"
                role="tab"
                aria-selected={!brutalMode}
                onClick={() => handleSelectMode(false)}
                className={`rounded-md px-2.5 py-0.5 font-semibold transition-colors ${
                  !brutalMode ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Analytical
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={brutalMode}
                onClick={() => handleSelectMode(true)}
                className={`rounded-md px-2.5 py-0.5 font-semibold transition-colors ${
                  brutalMode ? 'bg-rose-600 text-white' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Brutal Truth
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {(brutalMode ? BRUTAL_STYLES : ANALYTICAL_STYLES).map((style) => (
              <button
                key={style.id}
                type="button"
                onClick={() => handleSelectStyle(style.id)}
                className={`ui-control rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors ${
                  coachingStyle === style.id
                    ? brutalMode
                      ? 'border-rose-500/70 bg-rose-500/15 text-rose-600 dark:text-rose-300'
                      : 'border-primary bg-primary/15 text-primary'
                    : 'border-border/60 bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                {style.label}
              </button>
            ))}
          </div>

          <p className="mt-2 text-[11px] leading-snug text-muted-foreground">
            {ALL_COACHING_STYLES.find((s) => s.id === coachingStyle)?.hint}
            {brutalMode ? ' · Outputs full report first, then chats 1 question at a time.' : ''}
          </p>
        </div>
      </div>

      {/* Optional Persistent Personal "Core Why" Note */}
      <div className="overflow-hidden rounded-xl border border-border/60 bg-muted/20">
        <button
          type="button"
          onClick={() => setShowCoreWhy((v) => !v)}
          aria-expanded={showCoreWhy}
          className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs transition-colors hover:bg-muted/35"
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="font-semibold text-foreground">Personal &ldquo;Core Why&rdquo; Anchor (Optional)</span>
            <span className="truncate text-[11px] text-muted-foreground">
              {coreWhyNote.trim()
                ? 'Attached to prompt alongside active goals'
                : 'Uses AI memory first, or explores with you in chat'}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {whySavedState === 'saving' && <span className="font-mono text-[10px] text-muted-foreground">Saving…</span>}
            {whySavedState === 'saved' && <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">Saved</span>}
            <ChevronDown className={`h-3.5 w-3.5 text-muted-foreground transition-transform ${showCoreWhy ? 'rotate-180' : ''}`} />
          </div>
        </button>

        <AnimatePresence initial={false}>
          {showCoreWhy && (
            <motion.div {...collapseMotion()} className="overflow-hidden">
              <div className="space-y-2 border-t border-border/50 px-3.5 py-3">
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Optional identity note included so the AI knows who you&apos;re trying to become and what you&apos;re fighting for. Leave blank if you prefer letting your AI check its saved memory or guide you to discover your Why in chat.
                </p>
                <textarea
                  value={coreWhyNote}
                  onChange={(e) => updateCoreWhyNote(e.target.value)}
                  rows={2}
                  placeholder="e.g., Building unshakable discipline to prove to myself I finish what I start and create freedom for my family..."
                  aria-label="Personal Core Why and Identity Note"
                  className="w-full resize-y rounded-lg border border-border bg-card px-3 py-2 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Signal Pillar Checkboxes */}
      <div className="rounded-xl border border-border/60 bg-muted/25 p-3.5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Signals Included
          </span>
          {includeReflections && telemetry.reflections.entriesInWindow.length > 14 && (
            <div className="flex items-center gap-1 rounded-lg border border-border/60 bg-card p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setVerbatimScope('recent_14')}
                className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                  verbatimScope === 'recent_14' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Recent 14d logs
              </button>
              <button
                type="button"
                onClick={() => setVerbatimScope('all')}
                className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                  verbatimScope === 'all' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                All {telemetry.reflections.entriesInWindow.length}d logs
              </button>
            </div>
          )}
        </div>

        <label
          className={`mb-3 flex cursor-pointer items-start justify-between gap-3 rounded-xl border px-3 py-2.5 transition-colors ${
            isAbsoluteEverythingSelected
              ? 'border-primary/45 bg-primary/10'
              : 'border-border/60 bg-card/65 hover:border-primary/35'
          }`}
        >
          <span className="flex items-start gap-2.5 min-w-0">
            <input
              type="checkbox"
              checked={isAbsoluteEverythingSelected}
              onChange={(e) => handleToggleAbsoluteEverything(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
            />
            <span className="min-w-0">
              <span className="block text-xs font-semibold text-foreground">
                Absolute Everything (Whole Truth — Unfiltered)
              </span>
              <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                Selects all domains, all verbatim journals, notes, moved/deleted tasks, archived/deleted habits, Start/End timing punctuality, planned schedules, and broken/archived goals & promises.
              </span>
              {isAbsoluteEverythingSelected && promisesLocked && (
                <span className="mt-1 flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                  <Lock className="h-3 w-3 shrink-0" />
                  Promises excluded while PIN-locked — unlock in Promises to include them.
                </span>
              )}
            </span>
          </span>
        </label>

        <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
            <input type="checkbox" checked={includeFocus} onChange={(e) => setIncludeFocus(e.target.checked)} className="h-3.5 w-3.5 accent-primary" />
            <span>Focus & Distractions</span>
            <span className="ml-auto font-mono text-[11px] tabular-nums text-muted-foreground">{telemetry.kpis.sessionsCount}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
            <input type="checkbox" checked={includeChill} onChange={(e) => setIncludeChill(e.target.checked)} className="h-3.5 w-3.5 accent-primary" />
            <span>Break Recovery</span>
            <span className="ml-auto font-mono text-[11px] tabular-nums text-muted-foreground">{telemetry.chill.sessionsCount}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
            <input type="checkbox" checked={includeHabits} onChange={(e) => setIncludeHabits(e.target.checked)} className="h-3.5 w-3.5 accent-primary" />
            <span>Habits & Streaks</span>
            <span className="ml-auto font-mono text-[11px] tabular-nums text-muted-foreground">{telemetry.habits.perHabit.length}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
            <input type="checkbox" checked={includeTasks} onChange={(e) => setIncludeTasks(e.target.checked)} className="h-3.5 w-3.5 accent-primary" />
            <span>Tasks & Estimates</span>
            <span className="ml-auto font-mono text-[11px] tabular-nums text-muted-foreground">{telemetry.tasks.planned}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
            <input type="checkbox" checked={includeGoals} onChange={(e) => setIncludeGoals(e.target.checked)} className="h-3.5 w-3.5 accent-primary" />
            <span>Active Goals</span>
            <span className="ml-auto font-mono text-[11px] tabular-nums text-muted-foreground">{activeGoalsCount}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
            <input type="checkbox" checked={includeReflections} onChange={(e) => setIncludeReflections(e.target.checked)} className="h-3.5 w-3.5 accent-primary" />
            <span>Reflections</span>
            <span className="ml-auto font-mono text-[11px] tabular-nums text-muted-foreground">{telemetry.reflections.daysJournaled}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
            <input type="checkbox" checked={includeWeeklyReviews} onChange={(e) => setIncludeWeeklyReviews(e.target.checked)} className="h-3.5 w-3.5 accent-primary" />
            <span>Weekly Reviews</span>
            <span className="ml-auto font-mono text-[11px] tabular-nums text-muted-foreground">{telemetry.reflections.weeklyReviewsInWindow.length}</span>
          </label>
          <label className={`flex items-center gap-2 text-xs ${promisesLocked ? 'cursor-not-allowed text-muted-foreground/50' : 'cursor-pointer text-foreground'}`}>
            <input
              type="checkbox"
              disabled={promisesLocked}
              checked={!promisesLocked && includePromises}
              onChange={(e) => setIncludePromises(e.target.checked)}
              className="h-3.5 w-3.5 accent-primary disabled:opacity-40"
            />
            <span className="truncate">{promisesLocked && promiseAccess.kind === 'locked' ? 'Promises (PIN)' : 'Promises'}</span>
            <span className="ml-auto font-mono text-[11px] tabular-nums text-muted-foreground">
              {promisesLocked ? <Lock className="h-3 w-3" /> : activePromisesCount}
            </span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
            <input type="checkbox" checked={includeChallenges} onChange={event => setIncludeChallenges(event.target.checked)} className="size-3.5 accent-primary" />
            <span>Challenges & outcomes</span>
            {includeChallenges && !challengeResults.loading && !challengeResults.error && <span className="ml-auto font-mono text-[11px] tabular-nums text-muted-foreground">{challengeResults.challenges.length}</span>}
          </label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border/60 pt-3">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
            <input type="checkbox" checked={detailedExport} onChange={event => {
              setIncludeItemDetails(event.target.checked);
            }} disabled={!includeTasks && !includeHabits && !includeGoals && !includeFocus && !includeWholeTruth} className="size-3.5 accent-primary" />
            Include individual tasks, habits and goals
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground has-[:disabled]:opacity-50">
            <input type="checkbox" checked={canIncludeNotes && includeItemNotes} onChange={event => setIncludeItemNotes(event.target.checked)}
              disabled={!canIncludeNotes} className="size-3.5 accent-primary" />
            Include notes and descriptions for selected details
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
            <input type="checkbox" checked={includeWholeTruth} onChange={event => setIncludeWholeTruth(event.target.checked)} className="size-3.5 accent-primary" />
            Include deletions, reschedules, Start/End discipline & schedules
          </label>
        </div>
      </div>

      {/* Prompt Preview */}
      <div className="relative">
        {previewLoading || previewError ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-muted/15 px-4 py-6 text-sm text-foreground">
            <span role="status">{previewLoading ? 'Loading the selected records…' : 'Some selected records could not be loaded.'}</span>
            {!previewLoading && challengeResults.error && <button type="button" onClick={challengeResults.reload} className="text-xs font-semibold text-primary hover:underline">Retry challenges</button>}
          </div>
        ) : !hasAnySignal ? (
          <div className="flex min-h-[160px] flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/15 p-6 text-center">
            <Sparkles className="mb-2 h-6 w-6 text-muted-foreground/60" />
            <p className="text-sm font-semibold text-foreground">No recorded signals in this window</p>
            <p className="mt-1 max-w-sm text-xs text-muted-foreground">
              Select a wider range like 7 Weeks or enable additional pillars with logged activity.
            </p>
          </div>
        ) : (
          <>
            <textarea
              ref={promptRef}
              readOnly
              value={prompt}
              aria-label="Generated AI coaching prompt"
              className={`w-full resize-none rounded-xl border border-border bg-muted/40 px-3.5 py-3 font-mono text-xs leading-relaxed text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 ${
                compact ? 'h-48' : 'h-60 sm:h-72'
              }`}
            />
            <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-muted-foreground">
              <span>{telemetry.weeklySeries.length > 1 ? `Includes ${telemetry.weeklySeries.length}-week comparison table` : `${telemetry.window.dayCount}-day detailed breakdown`}</span>
              <span>{promptWordCount.toLocaleString()} words · {prompt.length.toLocaleString()} chars</span>
            </div>
          </>
        )}
      </div>

      {/* Copy + External AI Quick Launch */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={handleCopy}
          disabled={!promptReady}
          className="ui-control flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          <span>{copied ? 'Copied! Paste into your AI agent' : 'Copy Coaching Prompt'}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleCopyContextCard()}
          title="Copy compact Personal Context Card (Goals + Core Why + Keystone Habits + Weaknesses) to seed any new AI chat"
          className="ui-control flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-border/70 bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
        >
          {copiedCard ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5 text-primary" />}
          <span>{copiedCard ? 'Card Copied' : 'Copy Context Card'}</span>
        </button>

        <div className="grid grid-cols-4 gap-1.5 sm:w-auto">
          {AI_SERVICES.map((service) => (
            <a
              key={service.name}
              href={service.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-disabled={!isOnline}
              title={!isOnline ? `${service.name} requires an internet connection` : `Open ${service.name}`}
              onClick={(event) => void handleProviderLink(event, service.url, service.name)}
              className={`ui-control flex h-10 items-center justify-center gap-1 rounded-xl border border-border/70 bg-card px-2.5 text-xs font-medium text-foreground transition-colors ${!isOnline ? 'cursor-not-allowed opacity-45' : 'hover:bg-muted'}`}
            >
              <ExternalLink className="h-3 w-3 text-muted-foreground" />
              <span>{service.name}</span>
            </a>
          ))}
        </div>
      </div>
      {!isOnline && (
        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>Offline mode: prompt copying, context cards, and local response archiving still work. External AI links unlock when online.</span>
        </p>
      )}

      {/* Paste-Back & Save AI Coaching Guidance */}
      <div className="overflow-hidden rounded-xl border border-border/70 bg-card/50">
        <button
          type="button"
          onClick={() => setShowPasteBack((v) => !v)}
          aria-expanded={showPasteBack}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold text-foreground transition-colors hover:bg-muted/40"
        >
          <span>Paste & Archive AI Coaching Response</span>
          <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${showPasteBack ? 'rotate-180' : ''}`} />
        </button>

        <AnimatePresence initial={false}>
          {showPasteBack && (
            <motion.div {...collapseMotion()} className="overflow-hidden">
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

                <div className="flex items-center justify-between gap-3">
                  <p className="text-[11px] text-muted-foreground" role={reportTooLarge ? 'status' : undefined}>
                    {reportTooLarge ? 'This prompt and response exceed the synced archive limit. Use a shorter range or remove some details to save them.' : 'Save to your workspace archive.'}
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
                    <span>{savedResponse ? 'Saved!' : 'Save AI Response'}</span>
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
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
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            key="ai-studio-backdrop"
            className="fixed inset-0 z-50 bg-black/70 surface-tint"
            {...fadeMotion()}
            onClick={onClose}
          />

          <motion.div
            key="ai-studio-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="AI Coaching Prompt Studio"
            className="app-popup-surface fixed inset-0 z-50 flex flex-col overflow-hidden bg-card sm:inset-auto sm:left-1/2 sm:top-1/2 sm:max-h-[90vh] sm:w-full sm:max-w-3xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border sm:border-border"
            {...surfaceMotion()}
          >
            <div className="flex items-start justify-between border-b border-border px-5 py-4 shrink-0">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary" />
                  <h2 className="text-base font-semibold text-foreground">AI Coaching Prompt Studio</h2>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Package your multi-week telemetry, copy into any external AI, and archive the guidance received.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close studio"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 scrollbar-thin">
              <CoachingStudioPanel
                initialPreset={initialPreset}
                initialCustomStart={initialCustomStart}
                initialCustomEnd={initialCustomEnd}
                externalTelemetry={externalTelemetry}
                onSavedAiResponse={onSavedAiResponse}
              />
            </div>

            <div className="shrink-0 border-t border-border px-5 py-2.5 text-center text-[11px] text-muted-foreground">
              Nothing leaves your workspace automatically — you control every prompt you copy.
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  );
}
