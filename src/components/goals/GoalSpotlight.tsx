import { formatCommitmentDate } from '@/utils/commitmentDates';
import { useEffect, useState } from 'react';
import { collection, getDocs } from '@/lib/dataStore';
import { CommitmentSpotlight } from './CommitmentSpotlight';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { useHabits } from '../../hooks/useHabits';
import type { Goal } from '../../types/goals';
import type { SegmentTask } from '../../types/tasks';
import type { HabitDefinition, TimeSegment } from '../../types/habits';

export function GoalSpotlight({ goal, goals, tasks, onClose, onEdit, onStatus, anchor, open }: {
  anchor?: HTMLElement | null;
  open?: boolean;
  goal: Goal; goals: Goal[]; tasks: SegmentTask[]; onClose: () => void;
  onEdit: (goal: Goal) => void; onStatus: (goal: Goal, status: 'active' | 'completed' | 'broken') => Promise<void>;
}) {
  const { user } = useAuth();
  const { segments, segmentTemplates, dayTemplates, historyLogs } = useHabits();
  const [pastSegments, setPastSegments] = useState<TimeSegment[]>([]);
  const [historyError, setHistoryError] = useState(false);
  const [loading, setLoading] = useState(true);
  const userUid = user?.uid ?? null;
  useEffect(() => {
    let active = true;
    if (!userUid) { setLoading(false); return; }
    getDocs(collection(db, 'users', userUid, 'dailyHabits')).then(snapshot => {
      if (active) setPastSegments(snapshot.docs.flatMap(doc => doc.data().segments ?? []));
    }).catch(() => { if (active) setHistoryError(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userUid, goal.id]);
  const habits = new Map<string, HabitDefinition>();
  [...pastSegments, ...segments, ...segmentTemplates, ...dayTemplates.flatMap(day => day.segments)].forEach(segment => {
    if (segment.goalIds?.includes(goal.id)) segment.habits.forEach(habit => habits.set(habit.id, habit));
  });
  const traces = Object.values(goal.workHistory ?? {});
  const deletedHabits = new Set(traces.filter(trace => trace.kind === 'habit').map(trace => trace.id));
  const linkedTasks = tasks.filter(task => task.goalId === goal.id);
  const parent = goals.find(item => item.id === goal.parentGoalId);
  return <CommitmentSpotlight item={goal} kind="goal" anchor={anchor} open={open} onClose={onClose} onEdit={onEdit} onStatus={onStatus}>
          <dl className="my-6 grid grid-cols-2 gap-4 rounded-xl border border-border bg-background/40 p-4 text-sm">
            <div><dt className="text-xs text-muted-foreground">Deadline</dt><dd>{goal.deadline ? formatCommitmentDate(goal.deadline, false) : 'No deadline'}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Commitment</dt><dd className="capitalize">{goal.type}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Updated</dt><dd>{formatCommitmentDate(goal.updatedAt)}</dd></div>
            {parent && <div><dt className="text-xs text-muted-foreground">Supports</dt><dd>{parent.title}</dd></div>}
            {goal.targetValue != null && <div className="col-span-2"><dt className="text-xs text-muted-foreground">Measured progress</dt><dd className="text-xl font-semibold">{goal.currentValue ?? 0} / {goal.targetValue} {goal.progressUnit}</dd></div>}
          </dl>
          <div className="grid gap-6 sm:grid-cols-2"><section><h3 className="mb-3 font-semibold">Linked tasks · {linkedTasks.length}</h3><div className="space-y-2">{linkedTasks.length === 0 && <p className="text-xs text-muted-foreground">No linked tasks.</p>}{linkedTasks.map(task => <div key={task.id} className="rounded-xl border border-border p-3"><p className="text-sm font-medium">{task.title}</p><p className="mt-1 text-xs text-muted-foreground">{task.status} · {task.dateId}{task.estimatedMinutes ? ` · ${task.estimatedMinutes} min` : ''}</p>{task.notes && <p className="mt-2 whitespace-pre-wrap text-xs text-muted-foreground">{task.notes}</p>}{task.tags?.length ? <p className="mt-1 text-xs text-muted-foreground">{task.tags.join(' · ')}</p> : null}</div>)}</div></section>
          <section><h3 className="mb-3 font-semibold">Linked habits</h3><p className="mb-2 text-xs text-muted-foreground">Connected through schedules linked to this goal.</p>{loading && <p className="text-xs text-muted-foreground">Loading past schedules…</p>}{historyError && <p className="text-xs text-amber-500">Past schedules could not load. Current links are shown.</p>}<div className="space-y-2">{[...habits.values()].filter(habit => !deletedHabits.has(habit.id)).map(habit => {
            const finished = Object.entries(historyLogs[habit.id] ?? {}).filter(([, state]) => state.status === 'finished');
            return <div key={habit.id} className="rounded-xl border border-border p-3"><p className="text-sm font-medium">{habit.name}</p><p className="mt-1 text-xs text-muted-foreground">{finished.length} recorded completions · {habit.type.replace('_', ' ')}</p></div>;
          })}{!loading && habits.size === 0 && <p className="text-xs text-muted-foreground">No linked habits.</p>}</div></section></div>
          {traces.length > 0 && <section className="mt-6"><h3 className="mb-3 font-semibold">Past contributions · deleted work</h3><div className="space-y-2">{traces.map(trace => <div key={`${trace.kind}-${trace.id}`} className="app-glass-surface rounded-xl border border-border bg-muted/25 p-3"><p className="text-sm font-medium">{trace.title} <span className="text-xs font-normal text-muted-foreground">· {trace.kind}</span></p><p className="mt-1 text-xs text-muted-foreground">{trace.completedDates.length} completion{trace.completedDates.length === 1 ? '' : 's'} recorded · deleted {new Date(trace.deletedAt).toLocaleDateString()}</p>{trace.notes && <p className="mt-2 whitespace-pre-wrap text-xs text-muted-foreground">{trace.notes}</p>}</div>)}</div></section>}
          {!!goal.checkInNotes?.length && <section className="mt-6"><h3 className="mb-3 font-semibold">Checkup notes</h3>{goal.checkInNotes.map(note => <p key={note.id} className="mb-2 whitespace-pre-wrap text-sm text-muted-foreground">{note.date} · {note.note}</p>)}</section>}
    </CommitmentSpotlight>;
}
