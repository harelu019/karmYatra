import { AnimatePresence, motion } from 'framer-motion';
import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { completionMotion } from '@/components/ui/completion-motion';
import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Clock,
  Check,
  ArrowRight,
  Repeat,
  ChevronRight,
} from 'lucide-react';
import { useTasks } from '../../hooks/useTasks';
import { useCategories } from '../../hooks/useCategories';
import { useActivityDay } from '../../hooks/useActivityDay';
import { OverdueReviewModal } from '../modals/OverdueReviewModal';
import { toast } from '@/lib/toast';

export function OverdueTasksCard({ excludeIds, categoryId }: { excludeIds?: ReadonlySet<string>; categoryId?: string | null } = {}) {
  const completion = useSmoothCompletion();
  const { overdueTasks: allOverdueTasks, editTask, setTaskStatus } = useTasks();
  const overdueTasks = useMemo(() => allOverdueTasks.filter(task => !excludeIds?.has(task.id) && (!categoryId || task.categoryId === categoryId)), [allOverdueTasks, excludeIds, categoryId]);
  const { categories } = useCategories();
  const { todayId } = useActivityDay();

  const [modalOpen, setModalOpen] = useState(false);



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

  const getDaysOverdue = (dateId?: string) => {
    if (!dateId) return 'Overdue';
    const [y, m, d] = dateId.split('-').map(Number);
    const [ty, tm, td] = todayId.split('-').map(Number);
    const past = new Date(y, m - 1, d).getTime();
    const now = new Date(ty, tm - 1, td).getTime();
    const diffDays = Math.round((now - past) / (1000 * 60 * 60 * 24));
    if (diffDays <= 0) return 'Due today';
    if (diffDays === 1) return 'Yesterday';
    return `${diffDays}d ago`;
  };

  const totalOverdueMins = React.useMemo(
    () => overdueTasks.reduce((acc, t) => acc + (t.estimatedMinutes && t.estimatedMinutes > 0 ? t.estimatedMinutes : 25), 0),
    [overdueTasks],
  );

  return (
    <>
      <AnimatePresence initial={false}>
      {overdueTasks.length > 0 && <motion.div {...completionMotion()} key="overdue-card" className="rounded-3xl border border-rose-500/25 bg-rose-500/[0.04] p-5 space-y-3.5 shadow-sm">
        {/* Top Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-rose-500/15 text-rose-400">
              <AlertCircle className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                Overdue Tasks From Previous Days
                <span className="px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-400 text-[10px] font-mono font-bold">
                  {overdueTasks.length}
                </span>
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Incomplete tasks carried over ({totalOverdueMins >= 60 ? `${Math.floor(totalOverdueMins / 60)}h ${totalOverdueMins % 60 ? `${totalOverdueMins % 60}m` : ''}` : `${totalOverdueMins}m`} backlog)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="py-1.5 px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-semibold transition flex items-center gap-1 border border-rose-500/30"
          >
            <span>Review Hub</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Top 3 Overdue Task Previews */}
        <div className="space-y-2">
          <AnimatePresence initial={false}>
          {overdueTasks.slice(0, 3).map((task) => {
            const cat = categories.find((c) => c.id === task.categoryId);
            const overdueLabel = getDaysOverdue(task.dateId);

            return (
              <motion.div
                {...completionMotion()} data-completing={completion.isCompleting(task.id)}
                key={task.id}
                className="app-row flex items-center justify-between p-2.5 gap-2 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={(event) => completion.toggleCompletion(task.id, false, event.currentTarget, () => handleFinish(task.id, task.title))}
                    role="checkbox" aria-checked={completion.isCompleting(task.id)} aria-label={`Complete ${task.title}`} disabled={completion.isSaving(task.id)}
                    className="completion-checkbox task-completion-checkbox size-4"
                    title="Mark Completed"
                  >
                    <Check aria-hidden="true" />
                  </button>
                  <div className="min-w-0 truncate">
                    <span className="completion-title font-semibold text-foreground truncate block">
                      {task.title}
                    </span>
                    <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground font-mono">
                      <span className="text-rose-400 font-semibold">
                        {overdueLabel} ({task.dateId})
                      </span>
                      {task.estimatedMinutes && (
                        <>
                          <span>·</span>
                          <span>{task.estimatedMinutes}m</span>
                        </>
                      )}
                      {cat && (
                        <>
                          <span>·</span>
                          <span style={{ color: cat.color }}>{cat.name}</span>
                        </>
                      )}
                      {task.recurrence && (
                        <span className="text-purple-400 flex items-center gap-0.5">
                          <Repeat className="w-2.5 h-2.5" /> Recur
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={completion.isCompleting(task.id)}
                  onClick={() => handleMoveToToday(task.id, task.title)}
                  className="py-1 px-2.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary text-[11px] font-bold transition flex items-center gap-1 shrink-0"
                >
                  <span>Move Today</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </motion.div>
            );
          })}
          </AnimatePresence>
        </div>

        {/* View all button if > 3 */}
        {overdueTasks.length > 3 && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="w-full py-2 rounded-xl border border-dashed border-rose-500/30 text-rose-400 text-xs font-semibold hover:bg-rose-500/5 transition text-center"
          >
            + {overdueTasks.length - 3} more overdue tasks · Click to review all
          </button>
        )}
      </motion.div>}
      </AnimatePresence>

      <OverdueReviewModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
      />
    </>
  );
}
