import { useExitRetainedValue } from '@/components/ui/use-exit-retained-value';
import { useAuth } from '@/context/AuthContext';
import { useChillSessions } from '@/hooks/useChillSessions';
import { makeChillRecord } from '@/utils/chillTime';
import { useMemo, useState } from 'react';
import { Clock3 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useTasks } from '@/hooks/useTasks';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { toast } from '@/lib/toast';

interface Props { anchorElement?: HTMLElement | null; isOpen: boolean; onClose: () => void; startedAt: number; endedAt: number; onAssigned: () => void; canAssign: () => boolean }

export function AssignUntrackedModal(props: Props) {
  const interval = useMemo(() => props.isOpen ? { startedAt: props.startedAt, endedAt: props.endedAt } : null, [props.isOpen, props.startedAt, props.endedAt]);
  const renderedInterval = useExitRetainedValue(interval);
  return renderedInterval ? <AssignUntrackedForm key={renderedInterval.startedAt} {...props} {...renderedInterval} /> : null;
}

function AssignUntrackedForm({ isOpen, anchorElement, onClose, startedAt, endedAt, onAssigned, canAssign }: Props) {
  const { todayId } = useActivityDay();
  const { user } = useAuth();
  const { allTasks, addTask } = useTasks();
  const { save: saveChill } = useChillSessions();
  const { addSession } = useFocusSessions();
  const tasks = allTasks.filter(task => task.status === 'pending');
  const [taskId, setTaskId] = useState(tasks[0]?.id ?? '');
  const [mode, setMode] = useState<'existing' | 'new' | 'chill'>(tasks.length ? 'existing' : 'new');
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const seconds = Math.max(1, Math.floor((endedAt - startedAt) / 1000));
  const minutes = Math.floor(seconds / 60);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    const assign = async () => {
      if (!canAssign()) { toast.info('That untracked interval has changed. Open the reminder again.'); onClose(); return; }
      if (mode === 'chill') {
        const record = makeChillRecord(`untracked_${startedAt}`, startedAt, endedAt, 'untracked');
        if (!record) throw new Error('Invalid untracked interval');
        saveChill(record);
        onAssigned();
        toast.success('Untracked time logged as Break');
        return;
      }
      let task = tasks.find(item => item.id === taskId);
      if (mode === 'new') {
        const created = await addTask({ title: title.trim(), dateId: todayId, segmentId: '', segmentName: '', estimatedMinutes: Math.max(1, Math.round(seconds / 60)) });
        if (!created) throw new Error('Task could not be created');
        task = created;
        setTaskId(created.id);
        setMode('existing');
      }
      if (!task) throw new Error('Please select a task');
      await addSession({ recordId: `untracked_${startedAt}`, mode: 'pomodoro', phase: 'focus', completed: true, isManual: true, durationSeconds: seconds, targetDurationSeconds: seconds, startedAt: new Date(startedAt).toISOString(), endedAt: new Date(endedAt).toISOString(), taskId: task.id, taskTitle: task.title, categoryId: task.categoryId || null, notes: 'Assigned from untracked time' });
      onAssigned();
      toast.success('Time assigned to ' + task.title);
    };
    try {
      if (navigator.locks) {
        await navigator.locks.request(`karmyatra:assign-untracked:${user?.uid ?? ''}`, { ifAvailable: true }, async lock => {
          if (!lock) { toast.info('This interval is already being assigned in another window.'); return; }
          await assign();
        });
      } else {
        await assign();
      }
    } catch (error) {
      console.error('Could not assign untracked time', error);
      toast.error('Could not assign this time. Please try again.');
    } finally { setSaving(false); }
  };

  return <Dialog open={isOpen} onOpenChange={open => { if (!open && !saving) onClose(); }}>
    <DialogContent contextual anchorElement={anchorElement} className="w-[95vw] max-w-lg gap-0 overflow-hidden rounded-3xl p-0">
      <DialogHeader className="border-b border-amber-300/70 bg-amber-50 p-6 pr-12 dark:border-amber-500/30 dark:bg-amber-950/70">
        <DialogTitle className="flex items-center gap-2"><Clock3 aria-hidden="true" className="h-5 w-5 text-amber-800 dark:text-amber-300" /> Assign untracked time</DialogTitle>
        <DialogDescription className="text-amber-900 dark:text-amber-100">
          <strong className="mr-2 text-2xl font-bold tabular-nums">{minutes}m {seconds % 60}s</strong>Choose how to log this time.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4 p-6"><div className="flex rounded-xl bg-muted p-1 text-sm"><button type="button" onClick={() => setMode('existing')} className={`flex-1 rounded-lg px-2 py-2 ${mode === 'existing' ? 'bg-card font-semibold shadow-sm' : 'text-muted-foreground'}`}>Existing task</button><button type="button" onClick={() => setMode('new')} className={`flex-1 rounded-lg px-2 py-2 ${mode === 'new' ? 'bg-card font-semibold shadow-sm' : 'text-muted-foreground'}`}>New task</button><button type="button" onClick={() => setMode('chill')} className={`flex-1 rounded-lg px-2 py-2 ${mode === 'chill' ? 'bg-card font-semibold shadow-sm' : 'text-muted-foreground'}`}>Break</button></div>
      {mode === 'existing' ? <div className="space-y-2"><Label htmlFor="untracked-task">Task</Label><select id="untracked-task" value={taskId} onChange={event => setTaskId(event.target.value)} className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"><option value="">Choose a task</option>{tasks.map(task => <option key={task.id} value={task.id}>{task.title}</option>)}</select>{!tasks.length && <p className="text-xs text-muted-foreground">No pending tasks. Create one to assign this time.</p>}</div> : mode === 'new' ? <div className="space-y-2"><Label htmlFor="untracked-title">Task name</Label><Input id="untracked-title" value={title} onChange={event => setTitle(event.target.value)} placeholder="What were you working on?" maxLength={200} /></div> : <p className="text-sm text-muted-foreground">This interval will be added to your Break history and Schedule.</p>}</div>
      <DialogFooter className="border-t border-border/60 p-4"><Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button><Button className="border-amber-400 bg-amber-300 text-amber-950 hover:bg-amber-400" onClick={() => void save()} disabled={saving || (mode === 'new' ? !title.trim() : mode === 'existing' && !taskId)}>{saving ? 'Saving…' : mode === 'chill' ? 'Log as Break' : 'Assign time'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
