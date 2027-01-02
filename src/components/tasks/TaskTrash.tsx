import { getTaskSeriesId, isActivelyRepeatingTask } from '@/utils/taskRecurrence';
import { useMemo, useState } from 'react';
import { useTasks } from '@/hooks/useTasks';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { toast } from '@/lib/toast';
import { matchesWorkspaceSearch, workspaceSearchTerms } from '@/utils/workspaceSearch';
import type { SegmentTask } from '@/types/tasks';

export function TaskTrash({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { trashedTasks, restoreTask, permanentlyDeleteTask } = useTasks();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<SegmentTask | null>(null);
  const trashedById = useMemo(() => new Map(trashedTasks.map(task => [task.id, task])), [trashedTasks]);
  const trashedChildrenCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of trashedTasks) {
      if (item.parentTaskId) counts.set(item.parentTaskId, (counts.get(item.parentTaskId) ?? 0) + 1);
    }
    return counts;
  }, [trashedTasks]);
  const filtered = useMemo(() => {
    const terms = workspaceSearchTerms(search);
    return trashedTasks.filter(task => (!status || task.status === status) &&
      matchesWorkspaceSearch(terms, task.title, task.notes, task.dateId, ...(task.tags ?? [])))
      .sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? ''));
  }, [search, status, trashedTasks]);

  async function change(task: SegmentTask, erase: boolean, options?: { restoreChildren?: boolean; detachIfParentTrashed?: boolean }) {
    setBusy(true);
    try {
      if (erase) await permanentlyDeleteTask(task.id);
      else await restoreTask(task.id, options);
      setSelected(null);
      toast.success(
        erase
          ? 'Task permanently deleted'
          : options?.restoreChildren
            ? 'Task and subtasks restored'
            : options?.detachIfParentTrashed
              ? 'Subtask restored as standalone task'
              : 'Task restored',
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Trash could not be updated');
    } finally {
      setBusy(false);
    }
  }

  return <Dialog open={open} onOpenChange={next => { if (!busy) { setSelected(null); onOpenChange(next); } }}>
    <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Task Trash</DialogTitle>
        <DialogDescription>Restore tasks or permanently delete their details and linked task history.</DialogDescription>
      </DialogHeader>
      <div className="flex flex-wrap gap-2">
        <input className="min-w-0 flex-1 rounded-lg border bg-background px-3 py-2 text-sm" value={search} onChange={event => setSearch(event.target.value)} aria-label="Search Trash" placeholder="Search Trash" />
        <select className="rounded-lg border bg-background px-3 py-2 text-sm" value={status} onChange={event => setStatus(event.target.value)} aria-label="Filter by previous status">
          <option value="">Any status</option><option value="pending">Pending</option><option value="finished">Completed</option><option value="dropped">Dropped</option>
        </select>
      </div>
      {filtered.length === 0 ? <p className="py-4 text-sm text-muted-foreground">{trashedTasks.length ? 'No matching tasks.' : 'Trash is empty.'}</p> :
        <ul className="space-y-2">
          {filtered.map(task => {
            const childCount = trashedChildrenCount.get(task.id) ?? 0;
            const trashedParent = task.parentTaskId ? trashedById.get(task.parentTaskId) : undefined;
            return <li key={task.id} className="flex flex-wrap items-center gap-2 rounded-xl border p-3">
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium">{task.title}</p>
                <p className="text-xs capitalize text-muted-foreground">
                  {task.status} · {task.dateId}
                  {childCount > 0 ? ` · ${childCount} trashed ${childCount === 1 ? 'subtask' : 'subtasks'}` : ''}
                </p>
                {trashedParent && (
                  <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                    Parent “{trashedParent.title}” is still in Trash.
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {childCount > 0 ? (
                  <>
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void change(task, false, { restoreChildren: true })}>Restore with subtasks</Button>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void change(task, false)}>Parent only</Button>
                  </>
                ) : trashedParent ? (
                  <>
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void change(task, false, { detachIfParentTrashed: true })}>Restore standalone</Button>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void change(task, false)}>Keep linked</Button>
                  </>
                ) : (
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => void change(task, false)}>Restore</Button>
                )}
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setSelected(task)}>Delete forever</Button>
              </div>
            </li>;
          })}
        </ul>}
      {selected && <div className="rounded-xl border border-destructive/40 p-4" role="group" aria-label="Confirm permanent deletion">
        <p className="mb-3 text-sm">Permanently delete <strong>{selected.title}</strong> and its linked task history?</p>
        {isActivelyRepeatingTask(selected) && getTaskSeriesId(selected) === selected.id && <p className="mb-3 text-xs text-muted-foreground">This is the original task for a repeat series. Its future occurrences that have yet to be created will stop.</p>}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => setSelected(null)}>Cancel</Button>
          <Button variant="destructive" disabled={busy} onClick={() => void change(selected, true)}>{busy ? 'Deleting…' : 'Delete forever'}</Button>
        </DialogFooter>
      </div>}
    </DialogContent>
  </Dialog>;
}
