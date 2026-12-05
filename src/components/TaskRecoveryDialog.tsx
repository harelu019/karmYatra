import { useState } from 'react';
import { toast } from '@/lib/toast';
import { useTasks } from '@/hooks/useTasks';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export function TaskRecoveryDialog({
  open,
  onOpenChange,
  opener,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  opener: HTMLElement | null;
}) {
  const { trashedTasks, restoreTask } = useTasks();
  const [busy, setBusy] = useState<string | null>(null);
  const fail = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Could not restore this task');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent anchorElement={opener} className="max-h-[85vh] overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle>Task trash</DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Deleted tasks stay here until you restore them. Their focus history and goal links are kept.
          </DialogDescription>
        </DialogHeader>
        {trashedTasks.length === 0 && <p className="py-4 text-sm text-muted-foreground">Trash is empty.</p>}
        {[...trashedTasks]
          .sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? ''))
          .map((task) => (
            <div key={task.id} className="flex items-start gap-3 rounded-xl border border-border p-3">
              <div className="min-w-0 flex-1">
                <p className="task-title text-sm font-medium">{task.title}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">Originally planned for {task.dateId}</p>
              </div>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  setBusy(task.id);
                  void restoreTask(task.id).catch(fail).finally(() => setBusy(null));
                }}
                className="shrink-0 rounded-lg bg-primary/10 px-3 py-2 text-xs font-semibold text-primary disabled:opacity-50"
              >
                {busy === task.id ? 'Restoring…' : 'Restore'}
              </button>
            </div>
          ))}
      </DialogContent>
    </Dialog>
  );
}
