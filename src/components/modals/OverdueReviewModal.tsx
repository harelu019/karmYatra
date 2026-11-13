import { AnimatePresence, motion } from 'framer-motion';
import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { completionMotion } from '@/components/ui/completion-motion';
import React from 'react';
import {
  X,
  AlertCircle,
  Calendar,
  Clock,
  CheckCircle2,
  ArrowRight,
  Trash2,
  Repeat,
  Sparkles,
} from 'lucide-react';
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

  if (!isOpen) return null;

  const handleMoveToToday = async (taskId: string, title: string) => {
    try {
      await editTask(taskId, { dateId: todayId });
      toast.success(`Moved "${title}" to Today`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to move task');
    }
  };

  const handleFinish = async (taskId: string, title: string) => {
    try {
      await setTaskStatus(taskId, 'finished');
      toast.success(`Completed "${title}"`);
    } catch (err: any) {
      throw err;
    }
  };

  const handleDrop = async (taskId: string, title: string) => {
    try {
      await setTaskStatus(taskId, 'dropped');
      toast.info(`Dropped "${title}"`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to drop task');
    }
  };

  const handleBringAllToToday = async () => {
    if (overdueTasks.length === 0) return;
    try {
      const ids = overdueTasks.map((t) => t.id);
      await bulkMoveDate(ids, todayId);
      toast.success(`Brought ${ids.length} overdue tasks to Today!`);
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to move all tasks');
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 surface-tint animate-in fade-in duration-200">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="overdue-modal-title"
        className="app-popup-surface relative w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-3xl border border-rose-500/30 bg-card p-6 shadow-2xl space-y-5"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border/50">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 rounded-2xl bg-rose-500/15 text-rose-500">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div>
              <h2 id="overdue-modal-title" className="text-base font-bold text-foreground">
                Overdue Tasks Review
              </h2>
              <p className="text-xs text-muted-foreground">
                {overdueTasks.length === 0
                  ? 'All caught up! No overdue tasks.'
                  : `${overdueTasks.length} task${
                      overdueTasks.length === 1 ? '' : 's'
                    } pending from previous days`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Quick Bulk Action */}
        {overdueTasks.length > 0 && (
          <div className="flex items-center justify-between p-3.5 rounded-2xl border border-rose-500/20 bg-rose-500/5">
            <div className="text-xs">
              <span className="font-bold text-foreground block">
                Bulk Rollover
              </span>
              <span className="text-muted-foreground text-[11px]">
                Bring all incomplete tasks into today&apos;s schedule in one click.
              </span>
            </div>
            <button
              type="button"
              disabled={completion.completingTaskIds.size > 0}
              onClick={handleBringAllToToday}
              className="py-1.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-sm shrink-0 ml-2"
            >
              <ArrowRight className="w-3.5 h-3.5" /> Bring All to Today
            </button>
          </div>
        )}

        {/* Task Items List */}
        {overdueTasks.length === 0 ? (
          <div className="py-8 text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-400 mx-auto flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <p className="text-sm font-bold text-foreground">
              Clear Horizons!
            </p>
            <p className="text-xs text-muted-foreground max-w-xs mx-auto">
              You have no pending tasks carried over from previous days.
            </p>
          </div>
        ) : null}
          <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
            <AnimatePresence initial={false}>
            {overdueTasks.map((task) => {
              const cat = categories.find((c) => c.id === task.categoryId);
              const overdueLabel = getDaysOverdue(task.dateId);

              return (
                <motion.div
                  {...completionMotion()} data-completing={completion.isCompleting(task.id)}
                  key={task.id}
                  className="p-3.5 rounded-2xl border border-border/70 bg-muted/20 space-y-2.5 hover:border-border transition"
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
                      <div className="flex items-center gap-2 text-[11px] text-muted-foreground font-mono">
                        <span className="text-rose-400 font-semibold flex items-center gap-1">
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
                    role="checkbox" aria-checked={completion.isCompleting(task.id)} aria-label={`Complete ${task.title}`} disabled={completion.isSaving(task.id)}
                        title="Mark Completed"
                        className="completion-checkbox p-1.5 rounded-lg border border-border/60 bg-card text-emerald-400 hover:bg-emerald-500/10 transition"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={completion.isCompleting(task.id)}
                  onClick={() => handleMoveToToday(task.id, task.title)}
                        className="py-1 px-2.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold transition flex items-center gap-1 shadow-sm"
                      >
                        <span>Move to Today</span>
                      </button>
                      <button
                        type="button"
                        disabled={completion.isCompleting(task.id)}
                        onClick={() => handleDrop(task.id, task.title)}
                        title="Drop / Archive Task"
                        className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-400 hover:bg-rose-500/10 transition"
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
                </motion.div>
              );
            })}
            </AnimatePresence>
          </div>

        {/* Footer */}
        <div className="flex items-center justify-end pt-2 border-t border-border/50">
          <button
            type="button"
            onClick={onClose}
            className="py-2 px-5 rounded-xl border border-border text-xs font-semibold text-foreground hover:bg-muted transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
