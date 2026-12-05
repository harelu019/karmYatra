import * as React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { CssPresence } from '@/components/ui/css-motion';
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
import type { SavedAiCoachingResponse, SavedAnalysisReport } from '@/types/reports';
import { computeCoachingFollowUpOutcome, type CoachingFollowUpOutcome } from '@/utils/coachingFollowUp';
import { formatDurationSeconds } from '@/utils/focusTime';
import { extractCoachingCommitments } from '@/utils/generateAnalysisPrompt';
import { parseLocalDateId } from '@/utils/localDate';

type ArchiveFilter = 'all' | 'ai' | 'digest';

type ArchiveEntry =
  | {
      kind: 'digest';
      id: string;
      title: string;
      subtitle: string;
      timestamp: string;
      content: string;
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

function formatSignedDurationDelta(deltaSeconds: number): string {
  if (deltaSeconds === 0) return '0m';
  const sign = deltaSeconds > 0 ? '+' : '-';
  return `${sign}${formatDurationSeconds(Math.abs(deltaSeconds))}`;
}

function formatSignedPts(delta: number | null): string | null {
  if (delta === null) return null;
  return `${delta > 0 ? '+' : ''}${delta} pts`;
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
  const { settings } = useSettings();
  const { todayId, boundaryHour } = useActivityDay();
  const { sessions: focusSessions, loadFullHistory: loadAllFocusSessions } = useFocusSessions();
  const { sessions: chillSessions } = useChillSessions();
  const { allTasks, addTask, loadFullHistory: loadAllTasks } = useTasks();
  const { savedHabits, historyLogs, addAllDayHabit } = useHabits(todayId);
  const { goals } = useGoals();
  const { reflections, loadFullHistory: loadAllReflections } = useReflections();
  useEffect(() => {
    void Promise.all([loadAllReflections(), loadAllFocusSessions(), loadAllTasks()]);
  }, [loadAllReflections, loadAllFocusSessions, loadAllTasks]);
  const { allReviews } = useWeeklyReview();
  const { dayRecords } = useDayCycle();
  const { categories } = useCategories();
  const { appendCoreWhyLine } = useCoreWhyNote();

  const [filter, setFilter] = useState<ArchiveFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEntry, setSelectedEntry] = useState<ArchiveEntry | null>(null);
  const [readerTab, setReaderTab] = useState<'content' | 'prompt' | 'actions'>('content');
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [copiedReader, setCopiedReader] = useState(false);

  // Action commitment state inside AI coaching reader
  const [customCommitment, setCustomCommitment] = useState('');
  const [appliedActions, setAppliedActions] = useState<Record<string, string>>({});
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);

  const tomorrowId = useMemo(() => {
    const base = parseLocalDateId(todayId) ?? new Date();
    return format(addDays(base, 1), 'yyyy-MM-dd');
  }, [todayId]);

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
    return combinedEntries.filter((entry) => {
      if (filter === 'ai' && entry.kind !== 'ai') return false;
      if (filter === 'digest' && entry.kind !== 'digest') return false;
      if (q) {
        const hay = `${entry.title} ${entry.subtitle} ${entry.content}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [combinedEntries, filter, searchQuery]);

  const commitments = useMemo(() => {
    if (!selectedEntry || selectedEntry.kind !== 'ai') return [];
    return extractCoachingCommitments(selectedEntry.content, 10);
  }, [selectedEntry]);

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
    const text = readerTab === 'prompt' && entry.kind === 'ai' ? entry.promptUsed : entry.content;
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

      {/* Empty States */}
      {combinedEntries.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/10 px-6 py-10 text-center">
          <BookOpen className="mb-2.5 h-8 w-8 text-muted-foreground/45" />
          <h4 className="text-sm font-semibold text-foreground">No Saved Digests or AI Guidance Yet</h4>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
            Compile a factual digest above or copy the 7-Week AI Prompt, paste back your AI coach’s guidance, and archive it here.
          </p>
        </div>
      ) : filteredEntries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/10 p-6 text-center text-xs text-muted-foreground">
          No archived items match “{searchQuery}”.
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
      {typeof document !== 'undefined' &&
        createPortal(
          <CssPresence open={Boolean(selectedEntry)}>
            {(presenceState) => selectedEntry && (
              <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
                <div
                  data-state={presenceState}
                  className="ui-presence-fade fixed inset-0 bg-black/75 surface-tint"
                  onClick={() => setSelectedEntry(null)}
                />

                <div
                  data-state={presenceState}
                  role="dialog"
                  aria-modal="true"
                  aria-label={selectedEntry.title}
                  className="ui-presence-surface app-popup-surface relative z-10 flex max-h-[88vh] w-full flex-col overflow-hidden rounded-t-2xl border border-border bg-card sm:max-w-3xl sm:rounded-2xl"
                >
                  <div className="flex items-start justify-between gap-3 border-b border-border/60 px-5 py-4 shrink-0">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {selectedEntry.kind === 'ai' ? (
                          <Sparkles className="h-4 w-4 shrink-0 text-primary" />
                        ) : (
                          <FileText className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                        )}
                        <h3 className="truncate text-base font-bold text-foreground">{selectedEntry.title}</h3>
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
                      <X className="h-4 w-4" />
                    </button>
                  </div>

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
                    {readerTab === 'prompt' && selectedEntry.kind === 'ai' ? (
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
              </div>
            )}
          </CssPresence>,
          document.body,
        )}
    </div>
  );
}
