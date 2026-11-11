import { useState } from 'react';
import { Clock3 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useTasks } from '@/hooks/useTasks';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { toast } from '@/lib/toast';

interface Props { isOpen: boolean; onClose: () => void; startedAt: number; endedAt: number; onAssigned: () => void }

export function AssignUntrackedModal({ isOpen, onClose, startedAt, endedAt, onAssigned }: Props) {
  const { todayId } = useActivityDay();
  const { allTasks, addTask } = useTasks();
  const { addSession } = useFocusSessions();
  const tasks = allTasks.filter(task => task.status === 'pending');
  const [taskId, setTaskId] = useState(tasks[0]?.id ?? '');
  const [mode, setMode] = useState<'existing' | 'new'>(tasks.length ? 'existing' : 'new');
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const seconds = Math.max(1, Math.floor((endedAt - startedAt) / 1000));
  const minutes = Math.floor(seconds / 60);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      let task = tasks.find(item => item.id === taskId);
      if (mode === 'new') {
        const created = await addTask({ title: title.trim(), dateId: todayId, segmentId: '', segmentName: '', estimatedMinutes: Math.max(1, Math.round(seconds / 60)) });
        if (!created) throw new Error('Task could not be created');
        task = created;
        setTaskId(created.id);
        setMode('existing');
      }
      if (!task) throw new Error('Please select a task');
      await addSession({ mode: 'pomodoro', phase: 'focus', completed: true, isManual: true, durationSeconds: seconds, targetDurationSeconds: seconds, startedAt: new Date(startedAt).toISOString(), endedAt: new Date(endedAt).toISOString(), taskId: task.id, taskTitle: task.title, categoryId: task.categoryId || null, notes: 'Assigned from untracked time' });
      onAssigned();
      toast.success('Time assigned to ' + task.title);
    } catch (error) {
      console.error('Could not assign untracked time', error);
      toast.error('Could not assign this time. Please try again.');
    } finally { setSaving(false); }
  };

  return <Dialog open={isOpen} onOpenChange={open => { if (!open && !saving) onClose(); }}>
    <DialogContent className="w-[95vw] max-w-lg gap-0 overflow-hidden rounded-3xl p-0">
      <DialogHeader className="border-b border-amber-300/70 bg-amber-50 p-6 pr-12 dark:border-amber-500/30 dark:bg-amber-950/70">
        <DialogTitle className="flex items-center gap-2"><Clock3 aria-hidden="true" className="h-5 w-5 text-amber-800 dark:text-amber-300" /> Assign untracked time</DialogTitle>
        <DialogDescription className="text-amber-900 dark:text-amber-100">
          <strong className="mr-2 text-2xl font-bold tabular-nums">{minutes}m {seconds % 60}s</strong>Choose a task to log this time against.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4 p-6"><div className="flex rounded-xl bg-muted p-1 text-sm"><button type="button" onClick={() => setMode('existing')} className={`flex-1 rounded-lg px-2 py-2 ${mode === 'existing' ? 'bg-card font-semibold shadow-sm' : 'text-muted-foreground'}`}>Existing task</button><button type="button" onClick={() => setMode('new')} className={`flex-1 rounded-lg px-2 py-2 ${mode === 'new' ? 'bg-card font-semibold shadow-sm' : 'text-muted-foreground'}`}>New task</button></div>
      {mode === 'existing' ? <div className="space-y-2"><Label htmlFor="untracked-task">Task</Label><select id="untracked-task" value={taskId} onChange={event => setTaskId(event.target.value)} className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"><option value="">Choose a task</option>{tasks.map(task => <option key={task.id} value={task.id}>{task.title}</option>)}</select>{!tasks.length && <p className="text-xs text-muted-foreground">No pending tasks. Create one to assign this time.</p>}</div> : <div className="space-y-2"><Label htmlFor="untracked-title">Task name</Label><Input id="untracked-title" value={title} onChange={event => setTitle(event.target.value)} placeholder="What were you working on?" maxLength={200} /></div>}</div>
      <DialogFooter className="border-t border-border/60 p-4"><Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button><Button className="border-amber-400 bg-amber-300 text-amber-950 hover:bg-amber-400" onClick={() => void save()} disabled={saving || (mode === 'new' ? !title.trim() : !taskId)}>{saving ? 'Saving…' : 'Assign time'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
