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
  const trashedById = new Map(trashedTasks.map((task) => [task.id, task]));
  const trashedChildrenCount = new Map<string, number>();
  for (const item of trashedTasks) {
    if (item.parentTaskId) trashedChildrenCount.set(item.parentTaskId, (trashedChildrenCount.get(item.parentTaskId) ?? 0) + 1);
  }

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
          .map((task) => {
            const childCount = trashedChildrenCount.get(task.id) ?? 0;
            const trashedParent = task.parentTaskId ? trashedById.get(task.parentTaskId) : undefined;
            return (
              <div key={task.id} className="flex flex-wrap items-start gap-3 rounded-xl border border-border p-3">
                <div className="min-w-0 flex-1">
                  <p className="task-title text-sm font-medium">{task.title}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Originally planned for {task.dateId}
                    {childCount > 0 ? ` · ${childCount} trashed ${childCount === 1 ? 'subtask' : 'subtasks'}` : ''}
                  </p>
                  {trashedParent && (
                    <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                      Parent “{trashedParent.title}” is still in Trash.
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {childCount > 0 ? (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => {
                        setBusy(task.id);
                        void restoreTask(task.id, { restoreChildren: true }).catch(fail).finally(() => setBusy(null));
                      }}
                      className="shrink-0 rounded-lg bg-primary/10 px-3 py-2 text-xs font-semibold text-primary disabled:opacity-50"
                    >
                      {busy === task.id ? 'Restoring…' : 'Restore all'}
                    </button>
                  ) : null}
                  {trashedParent ? (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => {
                        setBusy(task.id);
                        void restoreTask(task.id, { detachIfParentTrashed: true }).catch(fail).finally(() => setBusy(null));
                      }}
                      className="shrink-0 rounded-lg bg-primary/10 px-3 py-2 text-xs font-semibold text-primary disabled:opacity-50"
                    >
                      {busy === task.id ? 'Restoring…' : 'Restore standalone'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => {
                        setBusy(task.id);
                        void restoreTask(task.id).catch(fail).finally(() => setBusy(null));
                      }}
                      className="shrink-0 rounded-lg bg-primary/10 px-3 py-2 text-xs font-semibold text-primary disabled:opacity-50"
                    >
                      {busy === task.id ? 'Restoring…' : childCount > 0 ? 'Parent only' : 'Restore'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
      </DialogContent>
    </Dialog>
  );
}
