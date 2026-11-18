import { totalChillSeconds } from '@/utils/chillTime';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useExitRetainedValue } from '@/components/ui/use-exit-retained-value';
import { format, parseISO } from 'date-fns';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Coffee,
  Flame,
  ListChecks,
  MessageSquareText,
  PencilLine,
  Save,
  Star,
  X,
} from 'lucide-react';
import { Link } from 'wouter';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useCategories } from '@/hooks/useCategories';
import { useChillSessions } from '@/hooks/useChillSessions';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useHabits } from '@/hooks/useHabits';
import { useReflections, type ReflectionEntry } from '@/hooks/useReflections';
import { useTasks } from '@/hooks/useTasks';
import { toast } from '@/lib/toast';
import { calendarDayBounds, calendarFocusBlocks } from '@/utils/calendarFocusBlocks';
import { formatDurationSeconds } from '@/utils/focusTime';
import { isScheduledOnDate } from '@/utils/habitSchedule';
import { parseLocalDateId } from '@/utils/localDate';

interface DayDrilldownModalProps {
  dateId: string | null;
  onClose: () => void;
}

function formatClockRange(fromMs: number, toMs: number): string {
  return `${format(new Date(fromMs), 'HH:mm')}–${format(new Date(toMs), 'HH:mm')}`;
}

export function DayDrilldownModal({ dateId, onClose }: DayDrilldownModalProps) {
  const renderedDate = useExitRetainedValue(dateId);
  return renderedDate && <DayDrilldownDialog dateId={renderedDate} open={Boolean(dateId)} onClose={onClose} />;
}

function DayDrilldownDialog({ dateId, open, onClose }: { dateId: string; open: boolean; onClose: () => void }) {
  const opener = useRef<HTMLElement | null>(null);
  const { boundaryHour } = useActivityDay();
  const { reflections, saveReflection } = useReflections();
  const { sessions: focusSessions } = useFocusSessions();
  const { sessions: chillSessions } = useChillSessions();
  const { allTasks } = useTasks();
  const { savedHabits, historyLogs } = useHabits();
  const { categories } = useCategories();

  const [editing, setEditing] = useState(false);
  const [draftGood, setDraftGood] = useState('');
  const [draftWrong, setDraftWrong] = useState('');
  const [draftImprove, setDraftImprove] = useState('');
  const [draftRating, setDraftRating] = useState(0);
  const [savingReflection, setSavingReflection] = useState(false);

  const reflection = useMemo(
    () => (dateId ? reflections.find((r) => r.date === dateId) ?? null : null),
    [reflections, dateId],
  );

  useEffect(() => {
    setEditing(false);
    setDraftGood(reflection?.good ?? '');
    setDraftWrong(reflection?.wrong ?? '');
    setDraftImprove(reflection?.improve ?? '');
    setDraftRating(reflection?.rating ?? 0);
  }, [dateId, reflection]);

  const timelineBlocks = useMemo(() => {
    if (!dateId) return [];
    return calendarFocusBlocks(focusSessions, dateId, chillSessions).sort((a, b) => a.from - b.from);
  }, [dateId, focusSessions, chillSessions]);

  const focusTotalSec = useMemo(
    () =>
      timelineBlocks
        .filter((b) => b.kind === 'focus')
        .reduce((acc, b) => acc + Math.max(0, Math.round((b.to - b.from) / 1000)), 0),
    [timelineBlocks],
  );

  const chillTotalSec = useMemo(
    () => dateId ? totalChillSeconds(chillSessions, ...calendarDayBounds(dateId)) : 0,
    [chillSessions, dateId],
  );

  const dayTasks = useMemo(() => {
    if (!dateId) return [];
    return allTasks.filter((t) => !t.deletedAt && t.status !== 'dropped' && t.dateId === dateId);
  }, [allTasks, dateId]);

  const dayHabits = useMemo(() => {
    if (!dateId) return [];
    const dayDate = parseLocalDateId(dateId) ?? new Date(`${dateId}T12:00:00`);
    return savedHabits
      .filter((h) => !h.archivedAt && isScheduledOnDate(h, dayDate))
      .map((h) => {
        const log = historyLogs[h.id]?.[dateId];
        return { id: h.id, name: h.name, status: log?.status ?? 'pending' };
      });
  }, [savedHabits, historyLogs, dateId]);

  const distractions = useMemo(() => {
    if (!dateId) return [];
    const items: string[] = [];
    timelineBlocks.forEach((b) => {
      if (b.kind === 'focus' && b.session?.distractions?.length) {
        b.session.distractions.forEach((d) => {
          if (d?.trim()) items.push(d.trim());
        });
      }
    });
    return items;
  }, [timelineBlocks, dateId]);

  const categoryById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  async function handleSaveJournal() {
    if (!dateId) return;
    setSavingReflection(true);
    try {
      const next: ReflectionEntry = {
        date: dateId,
        good: draftGood.trim(),
        wrong: draftWrong.trim(),
        improve: draftImprove.trim(),
        rating: draftRating > 0 ? draftRating : reflection?.rating,
        createdAt: reflection?.createdAt ?? new Date().toISOString(),
        ...(reflection?.favorite !== undefined ? { favorite: reflection.favorite } : {}),
      };
      await saveReflection(next);
      setEditing(false);
      toast.success('Journal entry updated.');
    } catch {
      toast.error('Could not save reflection.');
    } finally {
      setSavingReflection(false);
    }
  }

  if (typeof document === 'undefined') return null;

  const formattedDate = dateId
    ? (() => {
        try {
          return format(parseISO(dateId), 'EEEE, MMMM d, yyyy');
        } catch {
          return dateId;
        }
      })()
    : '';

  const finishedTasks = dayTasks.filter((t) => t.status === 'finished').length;
  const completedHabits = dayHabits.filter((h) => h.status === 'finished').length;

  return <Dialog open={open} onOpenChange={next => { if (!next && !savingReflection) onClose(); }}>
    <DialogContent hideClose aria-describedby={undefined}
      overlayClassName="bg-black/75"
      onOpenAutoFocus={() => {
        opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      }}
      onCloseAutoFocus={event => {
        if (opener.current?.isConnected && opener.current !== document.body) {
          event.preventDefault();
          opener.current.focus({ preventScroll: true });
        }
      }}
      className="bottom-0 top-auto flex max-h-[90dvh] max-w-none translate-y-0 flex-col gap-0 overflow-hidden rounded-t-2xl rounded-b-none bg-card p-0 sm:bottom-auto sm:top-1/2 sm:w-[calc(100%-2rem)] sm:max-w-4xl sm:-translate-y-1/2 sm:rounded-2xl">
            {/* Header */}
            <div className="flex items-start justify-between gap-3 border-b border-border/60 px-5 py-4 shrink-0">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                  Day Timeline & Reflection
                </p>
                <DialogTitle className="mt-0.5 truncate text-base font-bold text-foreground sm:text-lg">
                  {formattedDate}
                </DialogTitle>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-muted-foreground">
                  <span>Focus {formatDurationSeconds(focusTotalSec)}</span>
                  <span>·</span>
                  <span>Break {chillTotalSec > 0 && chillTotalSec < 60 ? `${chillTotalSec}s` : formatDurationSeconds(chillTotalSec)}</span>
                  <span>·</span>
                  <span>Tasks {finishedTasks}/{dayTasks.length}</span>
                  <span>·</span>
                  <span>Habits {completedHabits}/{dayHabits.length}</span>
                  {reflection?.rating ? (
                    <>
                      <span>·</span>
                      <span className="inline-flex items-center gap-0.5 font-semibold text-amber-500">
                        <Star className="h-3 w-3 fill-amber-500" />
                        {reflection.rating}/5
                      </span>
                    </>
                  ) : null}
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close day detail"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Side-by-Side Body */}
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 scrollbar-thin">
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* Left Column: Journal Reflection + Habits & Tasks */}
                <div className="flex flex-col gap-4 lg:col-span-6">
                  <section className="rounded-xl border border-border/60 bg-muted/20 p-4">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        <MessageSquareText className="h-3.5 w-3.5 text-primary" />
                        <span>Daily Reflection</span>
                      </h3>
                      <button
                        type="button"
                        onClick={() => setEditing((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary/10"
                      >
                        <PencilLine className="h-3 w-3" />
                        <span>{editing ? 'Cancel' : reflection ? 'Edit' : 'Write'}</span>
                      </button>
                    </div>

                    {editing ? (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-medium text-muted-foreground">Day Rating</span>
                          <div className="flex items-center gap-1">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <button
                                key={n}
                                type="button"
                                onClick={() => setDraftRating(n)}
                                aria-label={`Rate day ${n} of 5`}
                                className="rounded-md p-1 transition-colors hover:bg-muted"
                              >
                                <Star
                                  className={`h-4 w-4 ${
                                    n <= draftRating
                                      ? 'fill-amber-400 text-amber-500'
                                      : 'text-muted-foreground/40'
                                  }`}
                                />
                              </button>
                            ))}
                          </div>
                        </div>

                        <label className="block space-y-1 text-xs">
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400">What I&apos;m Proud Of</span>
                          <textarea
                            rows={2}
                            value={draftGood}
                            onChange={(e) => setDraftGood(e.target.value)}
                            className="w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                          />
                        </label>
                        <label className="block space-y-1 text-xs">
                          <span className="font-semibold text-rose-500">Where I Fell Short</span>
                          <textarea
                            rows={2}
                            value={draftWrong}
                            onChange={(e) => setDraftWrong(e.target.value)}
                            className="w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                          />
                        </label>
                        <label className="block space-y-1 text-xs">
                          <span className="font-semibold text-primary">Next Intentions</span>
                          <textarea
                            rows={2}
                            value={draftImprove}
                            onChange={(e) => setDraftImprove(e.target.value)}
                            className="w-full rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                          />
                        </label>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={savingReflection}
                            onClick={() => void handleSaveJournal()}
                            className="ui-control inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                          >
                            <Save className="h-3.5 w-3.5" />
                            <span>{savingReflection ? 'Saving…' : 'Save Reflection'}</span>
                          </button>
                        </div>
                      </div>
                    ) : reflection && (reflection.good || reflection.wrong || reflection.improve) ? (
                      <div className="space-y-3 text-xs">
                        {reflection.good?.trim() && (
                          <div>
                            <p className="font-semibold text-emerald-600 dark:text-emerald-400">Proud / Wins</p>
                            <p className="mt-0.5 whitespace-pre-wrap leading-relaxed text-foreground">{reflection.good}</p>
                          </div>
                        )}
                        {reflection.wrong?.trim() && (
                          <div>
                            <p className="font-semibold text-rose-500">Where I Fell Short</p>
                            <p className="mt-0.5 whitespace-pre-wrap leading-relaxed text-foreground">{reflection.wrong}</p>
                          </div>
                        )}
                        {reflection.improve?.trim() && (
                          <div>
                            <p className="font-semibold text-primary">Intentions</p>
                            <p className="mt-0.5 whitespace-pre-wrap leading-relaxed text-foreground">{reflection.improve}</p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        No journal reflection recorded for {dateId}.
                      </p>
                    )}
                  </section>

                  {/* Habits + Tasks summary */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <section className="rounded-xl border border-border/60 bg-muted/15 p-3.5">
                      <h4 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        <Flame className="h-3.5 w-3.5 text-emerald-500" />
                        <span>Habits ({completedHabits}/{dayHabits.length})</span>
                      </h4>
                      {dayHabits.length > 0 ? (
                        <ul className="space-y-1 text-xs">
                          {dayHabits.map((h) => (
                            <li key={h.id} className="flex items-center justify-between gap-2">
                              <span
                                className={`truncate ${
                                  h.status === 'finished' ? 'text-foreground' : 'text-muted-foreground'
                                }`}
                              >
                                {h.name}
                              </span>
                              <span
                                className={`shrink-0 font-mono text-[10px] font-semibold uppercase ${
                                  h.status === 'finished'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : h.status === 'skipped'
                                      ? 'text-muted-foreground'
                                      : 'text-amber-500'
                                }`}
                              >
                                {h.status}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">No habits scheduled.</p>
                      )}
                    </section>

                    <section className="rounded-xl border border-border/60 bg-muted/15 p-3.5">
                      <h4 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        <ListChecks className="h-3.5 w-3.5 text-primary" />
                        <span>Tasks ({finishedTasks}/{dayTasks.length})</span>
                      </h4>
                      {dayTasks.length > 0 ? (
                        <ul className="space-y-1 text-xs">
                          {dayTasks.slice(0, 8).map((t) => (
                            <li key={t.id} className="flex items-center gap-1.5">
                              <CheckCircle2
                                className={`h-3 w-3 shrink-0 ${
                                  t.status === 'finished' ? 'text-emerald-500' : 'text-muted-foreground/40'
                                }`}
                              />
                              <span
                                className={`truncate ${
                                  t.status === 'finished' ? 'text-muted-foreground line-through' : 'text-foreground'
                                }`}
                              >
                                {t.title}
                              </span>
                            </li>
                          ))}
                          {dayTasks.length > 8 && (
                            <li className="text-[11px] text-muted-foreground">+{dayTasks.length - 8} more</li>
                          )}
                        </ul>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">No tasks scheduled.</p>
                      )}
                    </section>
                  </div>
                </div>

                {/* Right Column: Chronological Focus & Chill Timeline */}
                <div className="flex flex-col gap-3 lg:col-span-6">
                  <section className="flex-1 rounded-xl border border-border/60 bg-muted/20 p-4">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        <Clock className="h-3.5 w-3.5 text-primary" />
                        <span>Recorded Timeline</span>
                      </h3>
                      <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        Boundary {boundaryHour}:00 · {timelineBlocks.filter((b) => b.kind === 'focus').length} focus blocks
                      </span>
                    </div>

                    {timelineBlocks.length > 0 ? (
                      <div className="divide-y divide-border/40">
                        {timelineBlocks.map((block) => {
                          const durSeconds = Math.max(1, Math.round((block.to - block.from) / 1000));
                          const cat = block.session?.subject
                            ? categoryById.get(block.session.subject)
                            : undefined;
                          const isChill = block.kind === 'chill' || block.kind === 'chill-running';
                          const isBreak = block.kind === 'break';

                          return (
                            <div key={block.id} className="flex items-start justify-between gap-3 py-2 text-xs">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  {isChill ? (
                                    <Coffee className="h-3.5 w-3.5 shrink-0 text-teal-500" />
                                  ) : (
                                    <span
                                      className="h-2 w-2 shrink-0 rounded-full"
                                      style={{
                                        backgroundColor: isBreak
                                          ? 'hsl(var(--muted-foreground))'
                                          : cat?.color ?? 'hsl(var(--primary))',
                                      }}
                                    />
                                  )}
                                  <span
                                    className={`truncate font-medium ${
                                      isBreak ? 'text-muted-foreground' : 'text-foreground'
                                    }`}
                                  >
                                    {block.title}
                                  </span>
                                  {cat && (
                                    <span className="shrink-0 text-[11px] text-muted-foreground">
                                      ({cat.name})
                                    </span>
                                  )}
                                </div>
                                {block.session?.notes && (
                                  <p className="mt-0.5 pl-4 text-[11px] text-muted-foreground line-clamp-2">
                                    {block.session.notes}
                                  </p>
                                )}
                              </div>

                              <div className="shrink-0 text-right font-mono tabular-nums">
                                <p className="text-[11px] text-foreground">
                                  {durSeconds < 60 ? `${durSeconds}s` : formatDurationSeconds(durSeconds)}
                                </p>
                                <p className="text-[10px] text-muted-foreground">
                                  {formatClockRange(block.from, block.to)}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="rounded-lg border border-dashed border-border/60 px-4 py-8 text-center text-xs text-muted-foreground">
                        No chronological focus or break blocks recorded on {dateId}.
                      </div>
                    )}

                    {distractions.length > 0 && (
                      <div className="mt-3 border-t border-border/50 pt-3">
                        <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                          <AlertCircle className="h-3.5 w-3.5" />
                          <span>Logged Distractions ({distractions.length})</span>
                        </p>
                        <ul className="space-y-1 text-xs text-muted-foreground">
                          {distractions.map((item, idx) => (
                            <li key={idx}>• {item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                </div>
              </div>
            </div>

            {/* Footer links */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-muted/15 px-5 pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">
              <div className="flex items-center gap-3 text-xs">
                <Link
                  href={`/tasks?date=${dateId}`}
                  onClick={onClose}
                  className="font-semibold text-primary hover:underline"
                >
                  Open in Tasks
                </Link>
                <span className="text-border">·</span>
                <Link
                  href="/flashback"
                  onClick={onClose}
                  className="font-semibold text-muted-foreground hover:text-foreground"
                >
                  Open Flashback
                </Link>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="ui-control rounded-xl bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
              >
                Close
              </button>
            </div>
    </DialogContent>
  </Dialog>;
}
