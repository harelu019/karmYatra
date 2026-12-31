import * as React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ResponsivePopup } from '@/components/ui/ResponsivePopup';
import { addDays, format } from 'date-fns';
import {
  BookOpen,
  Calendar,
  CalendarPlus,
  Check,
  Copy,
  Download,
  FileText,
  Flame,
  Pin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { useSettings } from '@/context/SettingsContext';
import { useAuth } from '@/context/AuthContext';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useCategories } from '@/hooks/useCategories';
import { useChillSessions } from '@/hooks/useChillSessions';
import { useCoreWhyNote } from '@/hooks/useCoreWhyNote';
import { useDayCycle } from '@/hooks/useDayCycle';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useGoals } from '@/hooks/useGoals';
import { useHabits } from '@/hooks/useHabits';
import { useReflections } from '@/hooks/useReflections';
import { useTasks } from '@/hooks/useTasks';
import { useWeeklyReview } from '@/hooks/useWeeklyReview';
import { toast } from '@/lib/toast';
import type { HabitDefinition } from '@/types/habits';
import type { CoachingPlan, CoachingPlanReview, SavedAiCoachingResponse, SavedAnalysisReport } from '@/types/reports';
import { updateCoachingReviewPlan } from '@/hooks/useAnalysisReports';
import { computeCoachingFollowUpOutcome, type CoachingFollowUpOutcome } from '@/utils/coachingFollowUp';
import { formatDurationSeconds } from '@/utils/focusTime';
import { extractCoachingCommitments } from '@/utils/generateAnalysisPrompt';
import { parseLocalDateId } from '@/utils/localDate';
import { validateCoachingPlan } from '@/utils/coachingPlan';

type ArchiveFilter = 'all' | 'ai' | 'digest';
type PlanFilter = 'all' | 'active' | 'reviewed' | 'without_plan';

type ArchiveEntry =
  | {
      kind: 'digest';
      id: string;
      title: string;
      subtitle: string;
      timestamp: string;
      content: string;
      rangeStart?: string;
      rangeEnd?: string;
      raw: SavedAnalysisReport;
    }
  | {
      kind: 'ai';
      id: string;
      title: string;
      subtitle: string;
      timestamp: string;
      content: string;
      promptUsed: string;
      rangeStart?: string;
      rangeEnd?: string;
      followUp?: CoachingFollowUpOutcome;
      raw: SavedAiCoachingResponse;
    };

interface AnalysisReportsProps {
  reports: SavedAnalysisReport[];
  aiResponses?: SavedAiCoachingResponse[];
  loading: boolean;
  onDeleteReport: (id: string) => Promise<void>;
  onDeleteAiResponse?: (id: string) => Promise<void>;
}

function newCoachingPlan(todayId: string): CoachingPlan {
  const start = parseLocalDateId(todayId) ?? new Date();
  const end = format(addDays(start, 6), 'yyyy-MM-dd');
  return {
    schemaVersion: 1,
    title: 'New coaching experiment',
    planDates: { start: todayId, end },
    goal: '',
    actionSteps: [],
    successSignals: [],
    fallback: '',
    reviewDate: end,
    evidenceReferences: [],
  };
}

function planMarkdown(plan: CoachingPlan): string {
  return [
    `## ${plan.title}`,
    `**Dates:** ${plan.planDates.start} to ${plan.planDates.end} · **Review:** ${plan.reviewDate}`,
    '',
    `**Goal:** ${plan.goal}`,
    '',
    '### Action steps',
    ...plan.actionSteps.map(step => `- ${step}`),
    '',
    '### Success signals',
    ...plan.successSignals.map(signal => `- ${signal}`),
    '',
    `**Low-capacity fallback:** ${plan.fallback}`,
    ...(plan.evidenceReferences.length ? ['', '### Evidence references', ...plan.evidenceReferences.map(item => `- ${item}`)] : []),
  ].join('\n');
}

function CoachingPlanEditor({ plan, onChange }: { plan: CoachingPlan; onChange: (next: CoachingPlan) => void }) {
  const lines = (field: 'actionSteps' | 'successSignals' | 'evidenceReferences', value: string) =>
    onChange({ ...plan, [field]: value.split('\n').map(item => item.trim()).filter(Boolean) });
  return <div className="space-y-3">
    <label className="block space-y-1 text-xs font-medium text-muted-foreground"><span>Title</span><input maxLength={120} value={plan.title} onChange={event => onChange({ ...plan, title: event.target.value })} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground" /></label>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      <label className="block space-y-1 text-xs font-medium text-muted-foreground"><span>Start</span><input type="date" value={plan.planDates.start} onChange={event => onChange({ ...plan, planDates: { ...plan.planDates, start: event.target.value } })} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground" /></label>
      <label className="block space-y-1 text-xs font-medium text-muted-foreground"><span>End</span><input type="date" value={plan.planDates.end} onChange={event => onChange({ ...plan, planDates: { ...plan.planDates, end: event.target.value } })} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground" /></label>
      <label className="block space-y-1 text-xs font-medium text-muted-foreground"><span>Review date</span><input type="date" value={plan.reviewDate} onChange={event => onChange({ ...plan, reviewDate: event.target.value })} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground" /></label>
    </div>
    <label className="block space-y-1 text-xs font-medium text-muted-foreground"><span>Goal</span><textarea maxLength={500} rows={2} value={plan.goal} onChange={event => onChange({ ...plan, goal: event.target.value })} className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground" /></label>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block space-y-1 text-xs font-medium text-muted-foreground"><span>Action steps <span className="font-normal">(one per line, up to 3)</span></span><textarea rows={4} value={plan.actionSteps.join('\n')} onChange={event => lines('actionSteps', event.target.value)} className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground" /></label>
      <label className="block space-y-1 text-xs font-medium text-muted-foreground"><span>Success signals <span className="font-normal">(one per line, up to 3)</span></span><textarea rows={4} value={plan.successSignals.join('\n')} onChange={event => lines('successSignals', event.target.value)} className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground" /></label>
    </div>
    <label className="block space-y-1 text-xs font-medium text-muted-foreground"><span>Low-capacity fallback</span><textarea maxLength={300} rows={2} value={plan.fallback} onChange={event => onChange({ ...plan, fallback: event.target.value })} className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground" /></label>
    <label className="block space-y-1 text-xs font-medium text-muted-foreground"><span>Evidence references <span className="font-normal">(optional, one per line, up to 8)</span></span><textarea rows={2} value={plan.evidenceReferences.join('\n')} onChange={event => lines('evidenceReferences', event.target.value)} className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground" /></label>
  </div>;
}

function formatSignedDurationDelta(deltaSeconds: number): string {
  if (deltaSeconds === 0) return '0m';
  const sign = deltaSeconds > 0 ? '+' : '-';
  return `${sign}${formatDurationSeconds(Math.abs(deltaSeconds))}`;
}

function formatSignedPts(delta: number | null): string | null {
  if (delta === null) return null;
  return `${delta > 0 ? '+' : ''}${delta} pts`;
}

function coachingOutcomeLabel(result?: CoachingPlanReview['result']): string {
  if (result === 'helped') return 'It helped';
  if (result === 'not_helped') return 'It did not help';
  if (result === 'unclear') return 'Unclear';
  return 'Outcome not recorded';
}

function formatReviewDate(value?: string): string {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Date unavailable';
  return new Date(value).toLocaleDateString();
}

function coachingReviewHistoryMarkdown(entry: SavedAiCoachingResponse): string[] {
  const history = entry.planReviews?.length ? entry.planReviews : entry.planReview ? [entry.planReview] : [];
  if (!history.length) return [];
  return ['', '## Experiment review history', ...history.map((review, index) => {
    const date = Number.isFinite(Date.parse(review.reviewedAt)) ? new Date(review.reviewedAt).toLocaleDateString() : 'Date unavailable';
    return `${index + 1}. **${coachingOutcomeLabel(review.result)}** · ${date}${review.note ? ` — ${review.note}` : ''}`;
  })];
}

function renderInlineBold(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

function MarkdownDocument({ content }: { content: string }) {
  const lines = content.split('\n');
  const blocks: React.ReactNode[] = [];
  let idx = 0;

  while (idx < lines.length) {
    const line = lines[idx];

    if (line.trim().startsWith('|') && idx + 1 < lines.length && lines[idx + 1].trim().startsWith('|')) {
      const tableLines: string[] = [];
      while (idx < lines.length && lines[idx].trim().startsWith('|')) {
        tableLines.push(lines[idx]);
        idx += 1;
      }
      const parseCells = (raw: string) =>
        raw
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());

      const headers = parseCells(tableLines[0]);
      const rows = tableLines.slice(2).map(parseCells);

      blocks.push(
        <div key={`tbl-${idx}`} className="my-3 overflow-x-auto rounded-xl border border-border/60">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border/60 bg-muted/40 text-[11px] font-semibold text-muted-foreground">
              <tr>
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="px-2.5 py-2 whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/40 font-mono tabular-nums">
              {rows.map((cells, rIdx) => (
                <tr key={rIdx} className="hover:bg-muted/20">
                  {cells.map((cell, cIdx) => (
                    <td key={cIdx} className="px-2.5 py-1.5 whitespace-nowrap text-foreground">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (line.startsWith('# ')) {
      blocks.push(
        <h1 key={idx} className="mt-2 mb-3 text-base sm:text-lg font-bold text-foreground">
          {line.slice(2)}
        </h1>,
      );
    } else if (line.startsWith('## ')) {
      blocks.push(
        <h2 key={idx} className="mt-5 mb-2 text-sm sm:text-base font-bold text-foreground">
          {line.slice(3)}
        </h2>,
      );
    } else if (line.startsWith('### ')) {
      blocks.push(
        <h3 key={idx} className="mt-4 mb-1.5 text-xs sm:text-sm font-semibold uppercase tracking-wide text-primary">
          {line.slice(4)}
        </h3>,
      );
    } else if (line.trim() === '---') {
      blocks.push(<hr key={idx} className="my-3 border-border/60" />);
    } else if (line.startsWith('- ') || /^\d+\.\s+/.test(line)) {
      const cleaned = line.startsWith('- ') ? line.slice(2) : line;
      blocks.push(
        <li key={idx} className="ml-4 list-disc py-0.5 text-xs sm:text-sm leading-relaxed text-muted-foreground">
          {renderInlineBold(cleaned)}
        </li>,
      );
    } else if (line.trim() === '') {
      blocks.push(<div key={idx} className="h-2" />);
    } else {
      blocks.push(
        <p key={idx} className="my-1 text-xs sm:text-sm leading-relaxed text-muted-foreground">
          {renderInlineBold(line)}
        </p>,
      );
    }
    idx += 1;
  }

  return <div>{blocks}</div>;
}

export function AnalysisReports({
  reports,
  aiResponses = [],
  loading,
  onDeleteReport,
  onDeleteAiResponse,
}: AnalysisReportsProps) {
  const { user } = useAuth();
  const { settings } = useSettings();
  const { todayId, boundaryHour } = useActivityDay();
  const { sessions: focusSessions, acquireFullHistory: acquireFocusHistory } = useFocusSessions();
  const { sessions: chillSessions } = useChillSessions();
  const { allTasks, addTask, acquireFullHistory: acquireTasksHistory } = useTasks();
  const { savedHabits, historyLogs, addAllDayHabit } = useHabits(todayId);
  const { goals } = useGoals();
  const { reflections, acquireFullHistory: acquireReflectionsHistory } = useReflections();
  const { dayRecords, acquireFullHistory: acquireDayRecordsHistory } = useDayCycle();
  useEffect(() => {
    const leases = [acquireReflectionsHistory(), acquireFocusHistory(), acquireTasksHistory(), acquireDayRecordsHistory()];
    void Promise.all(leases.map((lease) => lease.promise));
    return () => leases.forEach((lease) => lease.release());
  }, [acquireReflectionsHistory, acquireFocusHistory, acquireTasksHistory, acquireDayRecordsHistory]);
  const { allReviews } = useWeeklyReview();
  const { categories } = useCategories();
  const { appendCoreWhyLine } = useCoreWhyNote();

  const [filter, setFilter] = useState<ArchiveFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [planFilter, setPlanFilter] = useState<PlanFilter>('all');
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [selectedEntry, setSelectedEntry] = useState<ArchiveEntry | null>(null);
  const [readerTab, setReaderTab] = useState<'content' | 'plan' | 'prompt' | 'actions'>('content');
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [copiedReader, setCopiedReader] = useState(false);

  // Action commitment state inside AI coaching reader
  const [customCommitment, setCustomCommitment] = useState('');
  const [appliedActions, setAppliedActions] = useState<Record<string, string>>({});
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);
  const [planDraft, setPlanDraft] = useState<CoachingPlan | null>(null);
  const [editingPlan, setEditingPlan] = useState(false);
  const [planResultDraft, setPlanResultDraft] = useState<CoachingPlanReview['result']>('unclear');
  const [planNoteDraft, setPlanNoteDraft] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);

  const tomorrowId = useMemo(() => {
    const base = parseLocalDateId(todayId) ?? new Date();
    return format(addDays(base, 1), 'yyyy-MM-dd');
  }, [todayId]);

  const selectedEntryRef = useRef(selectedEntry);
  selectedEntryRef.current = selectedEntry;
  const selectedEntryId = selectedEntry?.id;

  useEffect(() => {
    const entry = selectedEntryRef.current;
    if (!entry || entry.kind !== 'ai') {
      setPlanDraft(null);
      setEditingPlan(false);
      setPlanNoteDraft('');
      setPlanResultDraft('unclear');
      return;
    }
    setPlanDraft(entry.raw.plan ?? null);
    setEditingPlan(false);
    setPlanNoteDraft(entry.raw.planReview?.note ?? '');
    setPlanResultDraft(entry.raw.planReview?.result ?? 'unclear');
  }, [selectedEntryId]);

  const combinedEntries = useMemo<ArchiveEntry[]>(() => {
    const digestEntries: ArchiveEntry[] = reports.map((report) => ({
      kind: 'digest',
      id: report.id,
      title: report.title,
      subtitle: report.rangeLabel
        ? `${report.rangeLabel}${report.generatedOffline ? ' · Compiled offline' : ''}`
        : report.generatedOffline
          ? 'Compiled offline'
          : 'Five-Pillar Digest',
      timestamp: report.timestamp,
      content: report.content,
      rangeStart: report.rangeStart,
      rangeEnd: report.rangeEnd,
      raw: report,
    }));

    const aiEntries: ArchiveEntry[] = aiResponses.map((item) => ({
      kind: 'ai',
      id: item.id,
      title: item.title || `${item.providerLabel || 'AI'} Coaching — ${item.weekRange || item.weekId}`,
      subtitle: `${item.providerLabel || 'AI Coach'} · ${item.weekRange || item.weekId}`,
      timestamp: item.createdAt,
      content: item.aiResponse,
      promptUsed: item.generatedPrompt,
      rangeStart: item.rangeStart,
      rangeEnd: item.rangeEnd,
      followUp: computeCoachingFollowUpOutcome({
        entry: item,
        todayId,
        dayBoundaryHour: boundaryHour,
        weekStartsOn: settings.weekStartsOn,
        focusSessions,
        chillSessions,
        tasks: allTasks,
        habits: savedHabits,
        habitHistory: historyLogs,
        goals,
        reflections,
        weeklyReviews: allReviews,
        dayRecords,
        categories,
      }),
      raw: item,
    }));

    return [...digestEntries, ...aiEntries].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }, [
    reports,
    aiResponses,
    todayId,
    boundaryHour,
    settings.weekStartsOn,
    focusSessions,
    chillSessions,
    allTasks,
    savedHabits,
    historyLogs,
    goals,
    reflections,
    allReviews,
    dayRecords,
    categories,
  ]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const invalidPeriod = Boolean(periodStart && periodEnd && periodStart > periodEnd);
    return combinedEntries.filter((entry) => {
      if (invalidPeriod) return false;
      if (filter === 'ai' && entry.kind !== 'ai') return false;
      if (filter === 'digest' && entry.kind !== 'digest') return false;
      if (planFilter !== 'all') {
        if (entry.kind !== 'ai') return false;
        const hasPlan = Boolean(entry.raw.plan);
        if (planFilter === 'without_plan' && hasPlan) return false;
        if (planFilter === 'active' && (!hasPlan || (entry.raw.planStatus ?? 'active') !== 'active')) return false;
        if (planFilter === 'reviewed' && (!hasPlan || entry.raw.planStatus !== 'reviewed')) return false;
      }
      if ((periodStart || periodEnd) && (!entry.rangeStart || !entry.rangeEnd || (periodEnd && entry.rangeStart > periodEnd) || (periodStart && entry.rangeEnd < periodStart))) return false;
      if (q) {
        const planText = entry.kind === 'ai' && entry.raw.plan
          ? `${entry.raw.plan.title} ${entry.raw.plan.goal} ${entry.raw.plan.actionSteps.join(' ')} ${entry.raw.plan.successSignals.join(' ')}`
          : '';
        const hay = `${entry.title} ${entry.subtitle} ${entry.content} ${planText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [combinedEntries, filter, searchQuery, planFilter, periodStart, periodEnd]);

  const hasUndatedRangeEntries = useMemo(
    () => combinedEntries.some(entry => !entry.rangeStart || !entry.rangeEnd),
    [combinedEntries],
  );
  const activePlansCount = aiResponses.filter(item => item.plan && (item.planStatus ?? 'active') === 'active').length;

  const commitments = useMemo(() => {
    if (!selectedEntry || selectedEntry.kind !== 'ai') return [];
    return extractCoachingCommitments(selectedEntry.content, 10);
  }, [selectedEntry]);
  const planDraftValidation = planDraft
    ? validateCoachingPlan(planDraft, todayId, { allowHistorical: Boolean(selectedEntry?.kind === 'ai' && selectedEntry.raw.plan) })
    : null;

  async function executeDelete(entry: ArchiveEntry) {
    const key = `${entry.kind}:${entry.id}`;
    setDeletingKey(key);
    try {
      if (entry.kind === 'digest') {
        await onDeleteReport(entry.id);
      } else if (onDeleteAiResponse) {
        await onDeleteAiResponse(entry.id);
      }
      if (selectedEntry?.id === entry.id && selectedEntry.kind === entry.kind) {
        setSelectedEntry(null);
      }
      toast.success('Removed from archive.');
    } catch (err) {
      console.error(err);
      toast.error('Could not remove item.');
    } finally {
      setDeletingKey(null);
      setConfirmDeleteKey(null);
    }
  }

  async function handleCopyEntry(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedReader(true);
      toast.success('Copied Markdown to clipboard.');
      window.setTimeout(() => setCopiedReader(false), 2000);
    } catch {
      toast.error('Clipboard copy unavailable.');
    }
  }

  function handleDownloadMarkdown(entry: ArchiveEntry) {
    const text = readerTab === 'prompt' && entry.kind === 'ai'
      ? entry.promptUsed
      : entry.kind === 'ai'
        ? [
            `Provider: ${entry.raw.providerLabel || 'AI'}`,
            `Selected period: ${entry.raw.rangeStart ?? 'unknown'} to ${entry.raw.rangeEnd ?? entry.raw.weekRange}`,
            entry.raw.baselineStart && entry.raw.baselineEnd ? `Personal baseline: ${entry.raw.baselineStart} to ${entry.raw.baselineEnd}` : '',
            entry.raw.promptVersion ? `Prompt version: ${entry.raw.promptVersion}` : '',
            '',
            '## Coaching Review',
            entry.raw.aiResponse,
            '',
            entry.raw.plan ? '## Next-Step Plan' : '## Next-Step Plan',
            entry.raw.plan ? planMarkdown(entry.raw.plan) : 'No structured plan saved.',
            ...coachingReviewHistoryMarkdown(entry.raw),
          ].filter(Boolean).join('\n')
        : entry.content;
    const blob = new Blob([`# ${entry.title}\n\n${text}`], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName = entry.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'report';
    link.href = url;
    link.download = `${safeName}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function applyPlanUpdateToSelection(update: { plan: CoachingPlan; planStatus: 'active' | 'reviewed'; planReview: CoachingPlanReview | null; planReviews?: CoachingPlanReview[] }) {
    setSelectedEntry(current => {
      if (!current || current.kind !== 'ai') return current;
      const raw = { ...current.raw, ...update };
      return { ...current, raw };
    });
  }

  async function savePlan() {
    if (!selectedEntry || selectedEntry.kind !== 'ai' || !planDraft || !user?.uid) return;
    const checked = validateCoachingPlan(planDraft, todayId, { allowHistorical: Boolean(selectedEntry.raw.plan) });
    if (checked.kind !== 'valid') {
      toast.error(`Fix the plan before saving: ${checked.message}`);
      return;
    }
    setSavingPlan(true);
    try {
      const update = { plan: checked.plan, planStatus: 'active' as const, planReview: selectedEntry.raw.planReview ?? null };
      await updateCoachingReviewPlan(user.uid, selectedEntry.id, update);
      setPlanDraft(checked.plan);
      setEditingPlan(false);
      applyPlanUpdateToSelection(update);
      toast.success('Coaching plan saved.');
    } catch (error) {
      console.error('[AnalysisReports] Could not save coaching plan:', error);
      toast.error('Could not save the coaching plan. Please retry.');
    } finally {
      setSavingPlan(false);
    }
  }

  async function recordPlanOutcome() {
    if (!selectedEntry || selectedEntry.kind !== 'ai' || !selectedEntry.raw.plan || !user?.uid) return;
    setSavingPlan(true);
    try {
      const review: CoachingPlanReview = {
        result: planResultDraft,
        reviewedAt: new Date().toISOString(),
        ...(planNoteDraft.trim() ? { note: planNoteDraft.trim().slice(0, 500) } : {}),
      };
      const update = {
        plan: selectedEntry.raw.plan,
        planStatus: 'reviewed' as const,
        planReview: review,
        planReviews: [
          ...(selectedEntry.raw.planReviews ?? (selectedEntry.raw.planReview ? [selectedEntry.raw.planReview] : [])),
          review,
        ],
      };
      await updateCoachingReviewPlan(user.uid, selectedEntry.id, update);
      applyPlanUpdateToSelection(update);
      toast.success('Experiment outcome recorded.');
    } catch (error) {
      console.error('[AnalysisReports] Could not record experiment outcome:', error);
      toast.error('Could not record this experiment outcome. Please retry.');
    } finally {
      setSavingPlan(false);
    }
  }

  async function reopenPlan() {
    if (!selectedEntry || selectedEntry.kind !== 'ai' || !selectedEntry.raw.plan || !user?.uid) return;
    setSavingPlan(true);
    try {
      const update = { plan: selectedEntry.raw.plan, planStatus: 'active' as const, planReview: selectedEntry.raw.planReview ?? null, planReviews: selectedEntry.raw.planReviews ?? (selectedEntry.raw.planReview ? [selectedEntry.raw.planReview] : []) };
      await updateCoachingReviewPlan(user.uid, selectedEntry.id, update);
      setPlanNoteDraft('');
      setPlanResultDraft('unclear');
      applyPlanUpdateToSelection(update);
      toast.success('Coaching plan reopened.');
    } catch (error) {
      console.error('[AnalysisReports] Could not reopen coaching plan:', error);
      toast.error('Could not reopen this coaching plan. Please retry.');
    } finally {
      setSavingPlan(false);
    }
  }

  async function handleCreateTaskFromCommitment(text: string, target: 'today' | 'tomorrow', idxKey: string) {
    if (!text.trim() || !selectedEntry) return;
    const actionKey = `${selectedEntry.id}:${idxKey}:task-${target}`;
    setBusyActionKey(actionKey);
    try {
      const targetDateId = target === 'tomorrow' ? tomorrowId : todayId;
      await addTask({
        title: text.trim().slice(0, 140),
        segmentId: '',
        segmentName: '',
        dateId: targetDateId,
        estimatedMinutes: 25,
        notes: `From AI Coaching (${selectedEntry.title})`,
      });
      setAppliedActions((prev) => ({
        ...prev,
        [`${selectedEntry.id}:${idxKey}`]: `Added to ${target === 'tomorrow' ? 'Tomorrow' : 'Today'}`,
      }));
      toast.success(`Added task for ${target === 'tomorrow' ? 'Tomorrow' : 'Today'}.`);
    } catch {
      toast.error('Could not create task from commitment.');
    } finally {
      setBusyActionKey(null);
    }
  }

  async function handleCreateHabitFromCommitment(text: string, idxKey: string) {
    if (!text.trim() || !selectedEntry) return;
    const actionKey = `${selectedEntry.id}:${idxKey}:habit`;
    setBusyActionKey(actionKey);
    try {
      const id =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? `habit_${crypto.randomUUID()}`
          : `habit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const habit: HabitDefinition = {
        id,
        name: text.trim().slice(0, 80),
        type: 'checkmark',
        allowSkipDays: false,
        skipDays: [],
        schedule: { type: 'daily' },
        archivedAt: null,
      };
      await addAllDayHabit(habit);
      setAppliedActions((prev) => ({
        ...prev,
        [`${selectedEntry.id}:${idxKey}`]: 'Added as daily Habit',
      }));
      toast.success('Created daily habit from coaching note.');
    } catch {
      toast.error('Could not create habit.');
    } finally {
      setBusyActionKey(null);
    }
  }

  async function handlePinToWhy(text: string, idxKey: string) {
    if (!text.trim() || !selectedEntry) return;
    const actionKey = `${selectedEntry.id}:${idxKey}:why`;
    setBusyActionKey(actionKey);
    try {
      await appendCoreWhyLine(text.trim());
      setAppliedActions((prev) => ({
        ...prev,
        [`${selectedEntry.id}:${idxKey}`]: 'Pinned to Core Why',
      }));
      toast.success('Pinned to your Personal Core Why.');
    } catch {
      toast.error('Could not update Core Why.');
    } finally {
      setBusyActionKey(null);
    }
  }

  if (loading && combinedEntries.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24 rounded-xl border border-border/50 bg-card p-4" />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3.5">
      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div role="tablist" aria-label="Filter saved reports" className="inline-flex rounded-xl border border-border/60 bg-muted/35 p-1">
          {(
            [
              { id: 'all', label: `All (${combinedEntries.length})` },
              { id: 'ai', label: `AI Coaching (${aiResponses.length})` },
              { id: 'digest', label: `Digests (${reports.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold tabular-nums transition-colors ${
                filter === tab.id
                  ? 'bg-card text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search coaching & digests..."
            aria-label="Search saved reports"
            className="w-full rounded-xl border border-border/60 bg-card py-1.5 pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_1.25fr]">
        <label className="space-y-1 text-[11px] font-semibold text-muted-foreground">
          <span>Period from</span>
          <input type="date" value={periodStart} max={periodEnd || undefined} onChange={event => setPeriodStart(event.target.value)} aria-label="Filter reports from date" className="w-full rounded-lg border border-border/60 bg-card px-2.5 py-2 text-xs text-foreground" />
        </label>
        <label className="space-y-1 text-[11px] font-semibold text-muted-foreground">
          <span>Period to</span>
          <input type="date" value={periodEnd} min={periodStart || undefined} onChange={event => setPeriodEnd(event.target.value)} aria-label="Filter reports to date" className="w-full rounded-lg border border-border/60 bg-card px-2.5 py-2 text-xs text-foreground" />
        </label>
        <label className="space-y-1 text-[11px] font-semibold text-muted-foreground">
          <span>Coaching plan status</span>
          <select value={planFilter} onChange={event => setPlanFilter(event.target.value as PlanFilter)} className="w-full rounded-lg border border-border/60 bg-card px-2.5 py-2 text-xs text-foreground">
            <option value="all">Any status</option>
            <option value="active">Active plans</option>
            <option value="reviewed">Reviewed plans</option>
            <option value="without_plan">Reports without a plan</option>
          </select>
        </label>
      </div>
      {activePlansCount > 0 && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/20 bg-primary/5 px-3.5 py-2.5">
        <p className="text-xs text-foreground"><strong>{activePlansCount} active {activePlansCount === 1 ? 'experiment' : 'experiments'}</strong><span className="text-muted-foreground"> awaiting your review</span></p>
        <button type="button" onClick={() => { setFilter('ai'); setPlanFilter('active'); setPeriodStart(''); setPeriodEnd(''); setSearchQuery(''); }} className="rounded-lg border border-primary/25 bg-card px-2.5 py-1.5 text-[11px] font-semibold text-primary hover:bg-primary/5">View active plans</button>
      </div>}
      {(periodStart || periodEnd) && hasUndatedRangeEntries && <p className="text-[11px] leading-relaxed text-muted-foreground">Older archive items without exact date-range metadata are hidden while a period filter is active.</p>}

      {/* Empty States */}
      {combinedEntries.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/10 px-6 py-10 text-center">
          <BookOpen className="mb-2.5 h-8 w-8 text-muted-foreground/45" />
          <h4 className="text-sm font-semibold text-foreground">No Saved Digests or Coaching Reviews Yet</h4>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
            Compile a factual digest above or create a Coaching Review from the selected telemetry range.
          </p>
        </div>
      ) : filteredEntries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/10 p-6 text-center text-xs text-muted-foreground">
          {periodStart && periodEnd && periodStart > periodEnd ? 'Choose a valid period: the start date must be on or before the end date.' : 'No archived items match the current search and filters.'}
        </div>
      ) : (
        <div className="divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/60 app-panel-fill">
          {filteredEntries.map((entry) => {
            const key = `${entry.kind}:${entry.id}`;
            const isConfirming = confirmDeleteKey === key;
            const isDeleting = deletingKey === key;
            const dateStr = (() => {
              const d = new Date(entry.timestamp);
              return isNaN(d.getTime())
                ? entry.timestamp
                : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
            })();
            const cleanPreview = entry.content.replace(/[#*`|\->]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
            const followUp = entry.kind === 'ai' ? entry.followUp : undefined;

            return (
              <div
                key={key}
                onClick={() => {
                  setReaderTab('content');
                  setSelectedEntry(entry);
                }}
                className="group flex cursor-pointer flex-col gap-2 px-4 py-3.5 transition-colors hover:bg-muted/25 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    {entry.kind === 'ai' ? (
                      <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                    )}
                    <h4 className="truncate text-sm font-semibold text-foreground group-hover:text-primary transition-colors">
                      {entry.title}
                    </h4>
                  </div>

                  <p className="line-clamp-1 text-xs text-muted-foreground">{cleanPreview}…</p>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      {dateStr}
                    </span>
                    <span>{entry.subtitle}</span>
                    {entry.kind === 'ai' && entry.raw.plan && <span className={`rounded-full px-2 py-0.5 font-sans font-semibold ${entry.raw.planStatus === 'reviewed' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-primary/10 text-primary'}`}>
                      {entry.raw.planStatus === 'reviewed' ? 'Reviewed' : 'Active plan'} · review {entry.raw.plan.reviewDate}
                    </span>}
                    {followUp?.hasFollowUpData && (
                      <span className="text-foreground">
                        Next {followUp.followUpDays}d:{' '}
                        <span
                          className={
                            followUp.focusSecondsDelta > 0
                              ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                              : followUp.focusSecondsDelta < 0
                                ? 'text-rose-500 font-semibold'
                                : ''
                          }
                        >
                          {formatSignedDurationDelta(followUp.focusSecondsDelta)} focus
                        </span>
                        {followUp.habitRateDelta !== null && (
                          <>
                            {' · '}
                            <span
                              className={
                                followUp.habitRateDelta > 0
                                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                  : followUp.habitRateDelta < 0
                                    ? 'text-rose-500 font-semibold'
                                    : ''
                              }
                            >
                              {formatSignedPts(followUp.habitRateDelta)} habits
                            </span>
                          </>
                        )}
                      </span>
                    )}
                  </div>
                </div>

                <div
                  className="flex shrink-0 items-center gap-1.5 self-end sm:self-center"
                  onClick={(e) => e.stopPropagation()}
                >
                  {isConfirming ? (
                    <>
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => void executeDelete(entry)}
                        className="rounded-lg bg-destructive px-2.5 py-1 text-[11px] font-semibold text-destructive-foreground transition-colors hover:bg-destructive/90 disabled:opacity-50"
                      >
                        {isDeleting ? 'Deleting…' : 'Delete'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteKey(null)}
                        className="rounded-lg border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteKey(key)}
                      aria-label={`Delete ${entry.title}`}
                      className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                      title="Remove from archive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Report / AI Guidance Reader Modal */}
      <ResponsivePopup.Root
        open={Boolean(selectedEntry)}
        onOpenChange={(next) => {
          if (!next) setSelectedEntry(null);
        }}
      >
        <ResponsivePopup.Portal>
          <ResponsivePopup.Overlay className="ui-presence-fade fixed inset-0 z-50 bg-[var(--app-scrim-bg)] surface-tint" />
          <ResponsivePopup.Content
            popupLayout="stage"
            aria-describedby={undefined}
            className="z-50 items-end p-0 sm:items-center sm:p-5"
          >
            {selectedEntry && (
              <div className="ui-presence-surface app-popup-surface flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border border-border bg-card pb-[env(safe-area-inset-bottom)] shadow-2xl sm:max-h-[88dvh] sm:rounded-2xl sm:pb-0">
                  <ResponsivePopup.Header className="flex items-start justify-between gap-3 border-b border-border/60 px-5 py-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {selectedEntry.kind === 'ai' ? (
                          <Sparkles className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                        ) : (
                          <FileText className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                        )}
                        <ResponsivePopup.Title className="truncate text-base font-bold text-foreground">
                          {selectedEntry.title}
                        </ResponsivePopup.Title>
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                        {selectedEntry.subtitle}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedEntry(null)}
                      aria-label="Close reader"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </ResponsivePopup.Header>

                  {/* Follow-up actuals comparison bar for saved AI coaching sessions */}
                  {selectedEntry.kind === 'ai' && selectedEntry.followUp && (
                    <div className="border-b border-border/60 bg-muted/20 px-5 py-2.5 shrink-0">
                      {selectedEntry.followUp.hasFollowUpData ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-foreground">
                            Follow-up Reality ({selectedEntry.followUp.followUpLabel} vs. coached week):
                          </span>
                          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
                            <span
                              className={
                                selectedEntry.followUp.focusSecondsDelta > 0
                                  ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                                  : selectedEntry.followUp.focusSecondsDelta < 0
                                    ? 'font-semibold text-rose-500'
                                    : 'text-muted-foreground'
                              }
                            >
                              Focus {formatSignedDurationDelta(selectedEntry.followUp.focusSecondsDelta)}
                            </span>
                            {selectedEntry.followUp.habitRateAfter !== null && (
                              <span
                                className={
                                  (selectedEntry.followUp.habitRateDelta ?? 0) > 0
                                    ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                                    : (selectedEntry.followUp.habitRateDelta ?? 0) < 0
                                      ? 'font-semibold text-rose-500'
                                      : 'text-muted-foreground'
                                }
                              >
                                Habits {selectedEntry.followUp.habitRateAfter}% (
                                {formatSignedPts(selectedEntry.followUp.habitRateDelta) ?? 'baseline'})
                              </span>
                            )}
                            {selectedEntry.followUp.taskRateAfter !== null && (
                              <span
                                className={
                                  (selectedEntry.followUp.taskRateDelta ?? 0) > 0
                                    ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                                    : (selectedEntry.followUp.taskRateDelta ?? 0) < 0
                                      ? 'font-semibold text-rose-500'
                                      : 'text-muted-foreground'
                                }
                              >
                                Tasks {selectedEntry.followUp.taskRateAfter}% (
                                {formatSignedPts(selectedEntry.followUp.taskRateDelta) ?? 'baseline'})
                              </span>
                            )}
                            {selectedEntry.followUp.avgDayRatingAfter !== null && (
                              <span className="text-amber-600 dark:text-amber-400">
                                Avg ★ {selectedEntry.followUp.avgDayRatingAfter}
                                {selectedEntry.followUp.avgDayRatingDelta !== null
                                  ? ` (${selectedEntry.followUp.avgDayRatingDelta > 0 ? '+' : ''}${selectedEntry.followUp.avgDayRatingDelta})`
                                  : ''}
                              </span>
                            )}
                          </div>
                        </div>
                      ) : (
                        <p className="font-mono text-[11px] text-muted-foreground">
                          Follow-up tracking starts tomorrow — your next 7 days of focus, habits &amp; tasks will compare directly against the coached week.
                        </p>
                      )}
                    </div>
                  )}

                  {selectedEntry.kind === 'ai' && (
                    <div className="flex flex-wrap items-center gap-1 border-b border-border/60 bg-muted/25 px-5 py-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setReaderTab('content')}
                        className={`rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                          readerTab === 'content' ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        AI Guidance Response
                      </button>
                      <button
                        type="button"
                        onClick={() => setReaderTab('plan')}
                        className={`rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                          readerTab === 'plan' ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        Next-Step Plan{selectedEntry.raw.planStatus === 'active' && selectedEntry.raw.plan ? ' · Active' : ''}
                      </button>
                      <button
                        type="button"
                        onClick={() => setReaderTab('actions')}
                        className={`rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                          readerTab === 'actions' ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        Turn Into Actions ({commitments.length})
                      </button>
                      {selectedEntry.promptUsed && (
                        <button
                          type="button"
                          onClick={() => setReaderTab('prompt')}
                          className={`rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                            readerTab === 'prompt' ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          Source Prompt Sent
                        </button>
                      )}
                    </div>
                  )}

                  <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 scrollbar-thin">
                    {readerTab === 'plan' && selectedEntry.kind === 'ai' ? (
                      <div className="mx-auto max-w-3xl space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h4 className="text-sm font-semibold text-foreground">Next-Step Plan / Experiment</h4>
                            <p className="mt-1 text-xs text-muted-foreground">Review and edit this plan independently. Saving it never changes the original AI response or creates app tasks.</p>
                          </div>
                          {selectedEntry.raw.plan && <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${selectedEntry.raw.planStatus === 'reviewed' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-primary/10 text-primary'}`}>
                            {selectedEntry.raw.planStatus === 'reviewed' ? 'Reviewed' : 'Active'}
                          </span>}
                        </div>
                        {editingPlan && planDraft ? (
                          <div className="space-y-4 rounded-xl border border-border/60 bg-muted/15 p-4">
                            <CoachingPlanEditor plan={planDraft} onChange={setPlanDraft} />
                            {planDraftValidation?.kind === 'invalid' && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{planDraftValidation.message}</p>}
                            <div className="flex flex-wrap justify-end gap-2">
                              <button type="button" onClick={() => { setEditingPlan(false); setPlanDraft(selectedEntry.raw.plan ?? null); }} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-muted-foreground hover:text-foreground">Cancel</button>
                              <button type="button" disabled={savingPlan || planDraftValidation?.kind !== 'valid'} onClick={() => void savePlan()} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{savingPlan ? 'Saving…' : selectedEntry.raw.plan ? 'Save plan' : 'Add plan'}</button>
                            </div>
                          </div>
                        ) : planDraft ? (
                          <div className="space-y-3 rounded-xl border border-border/60 bg-muted/15 p-4">
                            <MarkdownDocument content={planMarkdown(planDraft)} />
                            <div className="flex justify-end">
                              <button type="button" onClick={() => setEditingPlan(true)} className="rounded-lg border border-border/70 bg-card px-3 py-2 text-xs font-semibold text-foreground hover:border-primary/40">Edit plan</button>
                            </div>
                          </div>
                        ) : (
                          <div className="rounded-xl border border-dashed border-border/60 p-5 text-center">
                            <p className="text-xs leading-relaxed text-muted-foreground">This Coaching Review has no structured plan. You can keep it as a report or add a plan manually.</p>
                            <button type="button" onClick={() => { setPlanDraft(newCoachingPlan(todayId)); setEditingPlan(true); }} className="mt-3 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground">Add a plan</button>
                          </div>
                        )}
                        {selectedEntry.raw.plan && !editingPlan && (selectedEntry.raw.planStatus === 'reviewed' ? (
                          <section className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
                            <h5 className="text-xs font-semibold text-foreground">Experiment outcome · {coachingOutcomeLabel(selectedEntry.raw.planReview?.result)}</h5>
                            <p className="mt-1 text-[11px] text-muted-foreground">Reviewed {formatReviewDate(selectedEntry.raw.planReview?.reviewedAt)}</p>
                            {selectedEntry.raw.planReview?.note && <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-foreground">{selectedEntry.raw.planReview.note}</p>}
                            <button type="button" disabled={savingPlan} onClick={() => void reopenPlan()} className="mt-3 rounded-lg border border-border/70 bg-card px-3 py-2 text-xs font-semibold text-foreground">Reopen plan</button>
                          </section>
                        ) : (
                          <section className="space-y-3 rounded-xl border border-border/60 bg-muted/15 p-4">
                            <div>
                              <h5 className="text-xs font-semibold text-foreground">Review the experiment</h5>
                              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">Record what happened when the review date arrives. This is your report of the outcome, not a causal score.</p>
                            </div>
                            {selectedEntry.raw.planReview && <p className="rounded-lg bg-card/70 px-3 py-2 text-[11px] text-muted-foreground">Previous outcome: <strong className="text-foreground">{coachingOutcomeLabel(selectedEntry.raw.planReview.result)}</strong> · {formatReviewDate(selectedEntry.raw.planReview.reviewedAt)}</p>}
                            <div className="flex flex-wrap gap-2">
                              {([
                                ['helped', 'It helped'], ['not_helped', 'It did not help'], ['unclear', 'Unclear'],
                              ] as const).map(([result, label]) => <button key={result} type="button" aria-pressed={planResultDraft === result} onClick={() => setPlanResultDraft(result)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${planResultDraft === result ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card text-muted-foreground'}`}>{label}</button>)}
                            </div>
                            <label className="block space-y-1 text-[11px] font-medium text-muted-foreground"><span>What happened? <span className="font-normal">(optional)</span></span><textarea maxLength={500} rows={2} value={planNoteDraft} onChange={event => setPlanNoteDraft(event.target.value)} placeholder="Add your own short note about the result." className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground" /></label>
                            <div className="flex justify-end"><button type="button" disabled={savingPlan} onClick={() => void recordPlanOutcome()} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{savingPlan ? 'Saving…' : 'Record outcome'}</button></div>
                          </section>
                        ))}
                      </div>
                    ) : readerTab === 'prompt' && selectedEntry.kind === 'ai' ? (
                      <pre className="whitespace-pre-wrap rounded-xl border border-border/60 bg-muted/30 p-3.5 font-mono text-xs leading-relaxed text-foreground">
                        {selectedEntry.promptUsed}
                      </pre>
                    ) : readerTab === 'actions' && selectedEntry.kind === 'ai' ? (
                      <div className="space-y-4">
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          Convert extracted coaching steps or your own post-chat commitments into real tasks, daily habits, or your pinned Personal Core Why.
                        </p>

                        {/* Custom commitment quick creator */}
                        <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
                          <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                            Add Your Own Non-Negotiable Commitment
                          </label>
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <input
                              type="text"
                              value={customCommitment}
                              onChange={(e) => setCustomCommitment(e.target.value)}
                              placeholder="e.g., No phone before first 90m focus block"
                              className="flex-1 rounded-lg border border-border bg-card px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                            />
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={!customCommitment.trim() || busyActionKey !== null}
                                onClick={() => {
                                  const text = customCommitment.trim();
                                  void handleCreateTaskFromCommitment(text, 'tomorrow', 'custom').then(() =>
                                    setCustomCommitment(''),
                                  );
                                }}
                                className="ui-control inline-flex items-center gap-1 rounded-lg border border-border/70 bg-card px-2.5 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-45"
                              >
                                <CalendarPlus className="h-3 w-3 text-primary" />
                                <span>+ Tomorrow</span>
                              </button>
                              <button
                                type="button"
                                disabled={!customCommitment.trim() || busyActionKey !== null}
                                onClick={() => {
                                  const text = customCommitment.trim();
                                  void handleCreateHabitFromCommitment(text, 'custom').then(() =>
                                    setCustomCommitment(''),
                                  );
                                }}
                                className="ui-control inline-flex items-center gap-1 rounded-lg border border-border/70 bg-card px-2.5 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-45"
                              >
                                <Flame className="h-3 w-3 text-emerald-500" />
                                <span>+ Habit</span>
                              </button>
                              <button
                                type="button"
                                disabled={!customCommitment.trim() || busyActionKey !== null}
                                onClick={() => {
                                  const text = customCommitment.trim();
                                  void handlePinToWhy(text, 'custom').then(() => setCustomCommitment(''));
                                }}
                                className="ui-control inline-flex items-center gap-1 rounded-lg border border-border/70 bg-card px-2.5 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-45"
                              >
                                <Pin className="h-3 w-3 text-amber-500" />
                                <span>Pin to Why</span>
                              </button>
                            </div>
                          </div>
                        </div>

                        {commitments.length > 0 ? (
                          <div className="divide-y divide-border/50 rounded-xl border border-border/60 bg-muted/15">
                            {commitments.map((item, idx) => {
                              const itemKey = String(idx);
                              const statusNote = appliedActions[`${selectedEntry.id}:${itemKey}`];
                              return (
                                <div key={itemKey} className="flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-medium leading-relaxed text-foreground">{item}</p>
                                    {statusNote && (
                                      <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                                        <Check className="h-3 w-3" />
                                        <span>{statusNote}</span>
                                      </p>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap shrink-0 items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={busyActionKey !== null}
                                      onClick={() => void handleCreateTaskFromCommitment(item, 'tomorrow', itemKey)}
                                      className="ui-control inline-flex items-center gap-1 rounded-lg border border-border/70 bg-card px-2.5 py-1 text-[11px] font-semibold text-foreground hover:border-primary/50 hover:text-primary disabled:opacity-50"
                                    >
                                      <Plus className="h-3 w-3" />
                                      <span>Tomorrow</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyActionKey !== null}
                                      onClick={() => void handleCreateTaskFromCommitment(item, 'today', itemKey)}
                                      className="ui-control inline-flex items-center gap-1 rounded-lg border border-border/70 bg-card px-2.5 py-1 text-[11px] font-semibold text-foreground hover:border-primary/50 hover:text-primary disabled:opacity-50"
                                    >
                                      <Plus className="h-3 w-3" />
                                      <span>Today</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyActionKey !== null}
                                      onClick={() => void handleCreateHabitFromCommitment(item, itemKey)}
                                      className="ui-control inline-flex items-center gap-1 rounded-lg border border-border/70 bg-card px-2.5 py-1 text-[11px] font-semibold text-foreground hover:border-emerald-500/50 hover:text-emerald-600 dark:hover:text-emerald-400 disabled:opacity-50"
                                    >
                                      <Flame className="h-3 w-3" />
                                      <span>Habit</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyActionKey !== null}
                                      onClick={() => void handlePinToWhy(item, itemKey)}
                                      className="ui-control inline-flex items-center gap-1 rounded-lg border border-border/70 bg-card px-2.5 py-1 text-[11px] font-semibold text-foreground hover:border-amber-500/50 hover:text-amber-600 dark:hover:text-amber-400 disabled:opacity-50"
                                    >
                                      <Pin className="h-3 w-3" />
                                      <span>Why</span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="rounded-xl border border-dashed border-border/60 p-6 text-center text-xs text-muted-foreground">
                            No bulleted next steps were automatically detected in this response — use the input above to convert any commitment from your chat.
                          </div>
                        )}
                      </div>
                    ) : (
                      <MarkdownDocument content={selectedEntry.content} />
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-border/60 bg-muted/15 px-5 py-3 shrink-0">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyEntry(
                            readerTab === 'prompt' && selectedEntry.kind === 'ai'
                              ? selectedEntry.promptUsed
                              : readerTab === 'plan' && selectedEntry.kind === 'ai'
                                ? selectedEntry.raw.plan ? planMarkdown(selectedEntry.raw.plan) : 'No plan saved.'
                                : selectedEntry.content,
                          )
                        }
                        className="ui-control flex items-center gap-1.5 rounded-xl border border-border/70 bg-card px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
                      >
                        {copiedReader ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedReader ? 'Copied' : 'Copy Text'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadMarkdown(selectedEntry)}
                        className="ui-control flex items-center gap-1.5 rounded-xl border border-border/70 bg-card px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Save .md</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedEntry(null)}
                      className="ui-control rounded-xl bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                    >
                      Done
                    </button>
                  </div>
              </div>
            )}
          </ResponsivePopup.Content>
        </ResponsivePopup.Portal>
      </ResponsivePopup.Root>
    </div>
  );
}
