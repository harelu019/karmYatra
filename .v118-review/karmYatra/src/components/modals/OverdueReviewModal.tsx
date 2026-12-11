import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { useState } from 'react';
import {
  X,
  AlertCircle,
  Calendar,
  Clock,
  Check,
  CheckCircle2,
  ArrowRight,
  Trash2,
  Repeat,
  Inbox,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { useTasks } from '../../hooks/useTasks';
import { useCategories } from '../../hooks/useCategories';
import { useActivityDay } from '../../hooks/useActivityDay';
import { toast } from '@/lib/toast';

interface OverdueReviewModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function OverdueReviewModal({ isOpen, onClose }: OverdueReviewModalProps) {
  const completion = useSmoothCompletion(String(isOpen));
  const { overdueTasks, editTask, setTaskStatus, bulkMoveDate } = useTasks();
  const { categories } = useCategories();
  const { todayId } = useActivityDay();
  const [bulkBusy, setBulkBusy] = useState<'today' | 'draft' | null>(null);

  const handleMoveToToday = async (taskId: string, title: string) => {
    try {
      await editTask(taskId, { dateId: todayId });
      toast.success(`Moved "${title}" to Today`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to move task');
    }
  };

  const handleFinish = async (taskId: string, title: string) => {
    await setTaskStatus(taskId, 'finished');
    toast.success(`Completed "${title}"`);
  };

  const handleDrop = async (taskId: string, title: string) => {
    try {
      await setTaskStatus(taskId, 'dropped');
      toast.info(`Dropped "${title}"`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to drop task');
    }
  };

  const handleBringAllToToday = async () => {
    if (overdueTasks.length === 0 || bulkBusy) return;
    setBulkBusy('today');
    try {
      const ids = overdueTasks.map((t) => t.id);
      await bulkMoveDate(ids, todayId);
      toast.success(`Brought ${ids.length} overdue ${ids.length === 1 ? 'task' : 'tasks'} to Today`);
      onClose();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to move all tasks');
    } finally {
      setBulkBusy(null);
    }
  };

  const handleMoveAllToDraft = async () => {
    if (overdueTasks.length === 0 || bulkBusy) return;
    setBulkBusy('draft');
    try {
      const ids = overdueTasks.map((t) => t.id);
      await bulkMoveDate(ids, 'inbox');
      toast.success(`Moved ${ids.length} overdue ${ids.length === 1 ? 'task' : 'tasks'} to Draft`);
      onClose();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to move tasks to Draft');
    } finally {
      setBulkBusy(null);
    }
  };

  const getDaysOverdue = (dateId?: string) => {
    if (!dateId) return 'Overdue';
    const [y, m, d] = dateId.split('-').map(Number);
    const [ty, tm, td] = todayId.split('-').map(Number);
    const past = new Date(y, m - 1, d).getTime();
    const now = new Date(ty, tm - 1, td).getTime();
    const diffDays = Math.round((now - past) / (1000 * 60 * 60 * 24));
    if (diffDays <= 0) return 'Due today';
    if (diffDays === 1) return 'Yesterday';
    return `${diffDays} days ago`;
  };

  const actionLocked = bulkBusy !== null || completion.completingTaskIds.size > 0;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open && !bulkBusy) onClose(); }}>
      <DialogContent
        hideClose
        className="flex max-h-[88dvh] w-[min(38rem,calc(100vw-2rem))] max-w-none flex-col gap-0 overflow-hidden rounded-3xl border border-rose-500/30 bg-card p-0 shadow-2xl"
      >
        {/* Sticky Header */}
        <div className="sticky top-0 z-10 shrink-0 border-b border-border/50 bg-card/95 px-5 py-4 sm:px-6 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2.5 rounded-2xl bg-rose-500/15 text-rose-500 shrink-0">
                <AlertCircle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="text-base font-bold text-foreground">
                  Overdue Tasks Review
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground tabular-nums">
                  {overdueTasks.length === 0
                    ? 'All caught up! No overdue tasks.'
                    : `${overdueTasks.length} pending ${overdueTasks.length === 1 ? 'task' : 'tasks'} from previous days`}
                </DialogDescription>
              </div>
            </div>
            <button
              type="button"
              disabled={bulkBusy !== null}
              onClick={onClose}
              className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition shrink-0 disabled:opacity-40"
              aria-label="Close modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {overdueTasks.length > 0 && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={actionLocked}
                onClick={handleMoveAllToDraft}
                className="py-1.5 px-3 rounded-xl border border-border bg-background/70 hover:bg-muted text-foreground text-xs font-semibold transition flex items-center gap-1.5 disabled:opacity-50"
              >
                <Inbox className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{bulkBusy === 'draft' ? 'Moving…' : 'Move All to Draft'}</span>
              </button>
              <button
                type="button"
                disabled={actionLocked}
                onClick={handleBringAllToToday}
                className="py-1.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-sm disabled:opacity-50"
              >
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{bulkBusy === 'today' ? 'Moving…' : 'Bring All to Today'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Scrollable Task Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
          {overdueTasks.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-500 mx-auto flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <p className="text-sm font-bold text-foreground">
                Clear Horizons!
              </p>
              <p className="text-xs text-muted-foreground max-w-xs mx-auto">
                You have no pending tasks carried over from previous days.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {overdueTasks.map((task) => {
                const cat = categories.find((c) => c.id === task.categoryId);
                const overdueLabel = getDaysOverdue(task.dateId);

                return (
                  <div
                    data-completing={completion.isCompleting(task.id)}
                    key={task.id}
                    className="ui-enter-surface p-3.5 rounded-2xl border border-border/70 bg-muted/20 space-y-2.5 hover:border-border transition"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="completion-title text-xs font-bold text-foreground truncate">
                            {task.title}
                          </span>
                          {task.recurrence && (
                            <span className="flex items-center gap-0.5 text-[10px] text-purple-400 font-mono bg-purple-500/10 px-1.5 py-0.5 rounded-md">
                              <Repeat className="w-2.5 h-2.5" /> Recurring
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground font-mono tabular-nums">
                          <span className="text-rose-500 dark:text-rose-400 font-semibold flex items-center gap-1">
                            <Calendar className="w-3 h-3" /> {task.dateId} ({overdueLabel})
                          </span>
                          {task.estimatedMinutes && (
                            <>
                              <span>·</span>
                              <span className="flex items-center gap-0.5">
                                <Clock className="w-3 h-3" /> {task.estimatedMinutes}m
                              </span>
                            </>
                          )}
                          {cat && (
                            <>
                              <span>·</span>
                              <span
                                className="font-medium"
                                style={{ color: cat.color }}
                              >
                                {cat.name}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={(event) => completion.toggleCompletion(task.id, false, event.currentTarget, () => handleFinish(task.id, task.title))}
                          role="checkbox"
                          aria-checked={completion.isCompleting(task.id)}
                          aria-label={`Complete ${task.title}`}
                          disabled={completion.isSaving(task.id) || bulkBusy !== null}
                          title="Mark Completed"
                          className="completion-checkbox task-completion-checkbox size-7"
                        >
                          <Check aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={completion.isCompleting(task.id) || bulkBusy !== null}
                          onClick={() => handleMoveToToday(task.id, task.title)}
                          className="py-1 px-2.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold transition flex items-center gap-1 shadow-sm disabled:opacity-50"
                        >
                          <span>Move to Today</span>
                        </button>
                        <button
                          type="button"
                          disabled={completion.isCompleting(task.id) || bulkBusy !== null}
                          onClick={() => handleDrop(task.id, task.title)}
                          title="Drop / Archive Task"
                          aria-label={`Drop ${task.title}`}
                          className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 transition disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {task.notes && (
                      <p className="text-[11px] text-muted-foreground/80 italic line-clamp-1 bg-background/40 p-1.5 rounded-lg">
                        &ldquo;{task.notes}&rdquo;
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="sticky bottom-0 z-10 shrink-0 flex items-center justify-between gap-3 border-t border-border/50 bg-card/95 px-5 py-3.5 sm:px-6">
          <span className="text-xs text-muted-foreground tabular-nums">
            {overdueTasks.length > 0 ? `${overdueTasks.length} remaining` : 'Up to date'}
          </span>
          <button
            type="button"
            disabled={bulkBusy !== null}
            onClick={onClose}
            className="py-2 px-5 rounded-xl border border-border text-xs font-semibold text-foreground hover:bg-muted transition disabled:opacity-50"
          >
            Close
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
