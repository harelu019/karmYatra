import { useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useTasks } from '@/hooks/useTasks';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export function TaskRecoveryControls() {
  const { trashedTasks, restoreTask, canUndoTaskAction, undoLastTaskAction } = useTasks();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const fail = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Could not restore this task');
  return <>
    {(canUndoTaskAction || trashedTasks.length > 0) && <div className="fixed bottom-20 right-3 z-40 flex max-w-[calc(100vw-24px)] gap-2 rounded-2xl border border-border bg-card px-2 py-2 shadow-md md:bottom-4 md:right-5">
      {canUndoTaskAction && <button type="button" disabled={busy === 'undo'} onClick={() => {
        setBusy('undo'); void undoLastTaskAction().catch(fail).finally(() => setBusy(null));
      }} className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold hover:bg-muted disabled:opacity-50"><RotateCcw className="h-3.5 w-3.5" />Undo task action</button>}
      {trashedTasks.length > 0 && <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-muted-foreground hover:bg-muted"><Trash2 className="h-3.5 w-3.5" />Trash · {trashedTasks.length}</button>}
    </div>}
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-h-[85vh] overflow-y-auto rounded-2xl">
      <DialogHeader><DialogTitle>Task trash</DialogTitle></DialogHeader>
      <p className="text-xs text-muted-foreground">Deleted tasks stay here until you restore them. Their focus history and goal links are kept.</p>
      {trashedTasks.length === 0 && <p className="py-4 text-sm text-muted-foreground">Trash is empty.</p>}
      {[...trashedTasks].sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? '')).map((task) => <div key={task.id} className="flex items-start gap-3 rounded-xl border border-border p-3">
        <div className="min-w-0 flex-1"><p className="task-title text-sm font-medium">{task.title}</p><p className="mt-1 text-[11px] text-muted-foreground">Originally planned for {task.dateId}</p></div>
        <button type="button" disabled={busy !== null} onClick={() => {
          setBusy(task.id); void restoreTask(task.id).catch(fail).finally(() => setBusy(null));
        }} className="shrink-0 rounded-lg bg-primary/10 px-3 py-2 text-xs font-semibold text-primary disabled:opacity-50">{busy === task.id ? 'Restoring…' : 'Restore'}</button>
      </div>)}
    </DialogContent></Dialog>
  </>;
}
