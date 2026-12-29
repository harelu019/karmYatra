import { CssPresence } from '@/components/ui/css-motion';
import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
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
import { useOptionalDayCycle } from '../../hooks/useDayCycle';
import { OverdueReviewModal } from '../modals/OverdueReviewModal';
import { isActivelyRepeatingTask } from '../../utils/taskRecurrence';
import { toast } from '@/lib/toast';

export function OverdueTasksCard({ excludeIds, categoryId }: { excludeIds?: ReadonlySet<string>; categoryId?: string | null } = {}) {
  const completion = useSmoothCompletion();
  const { overdueTasks: allOverdueTasks, editTask, setTaskStatus } = useTasks();
  const overdueTasks = useMemo(() => allOverdueTasks.filter(task => !excludeIds?.has(task.id) && (!categoryId || task.categoryId === categoryId)), [allOverdueTasks, excludeIds, categoryId]);
  const { categories } = useCategories();
  const { todayId: clockTodayId } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const todayId = dayCycle?.activeDayId ?? clockTodayId;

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
    await setTaskStatus(taskId, 'finished');
    toast.success(`Completed "${title}"`);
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
      <CssPresence open={overdueTasks.length > 0}>
      {(state) => <div data-state={state} key="overdue-card" className="ui-presence-surface overdue-tasks-card rounded-2xl sm:rounded-3xl border p-3 sm:p-5 space-y-2.5 sm:space-y-3.5 shadow-sm">
        {/* Top Header */}
        <div className="flex items-start sm:items-center justify-between gap-2">
          <div className="flex items-start sm:items-center gap-2 sm:gap-2.5 min-w-0">
            <div className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl bg-rose-500/15 text-rose-400 shrink-0">
              <AlertCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs font-bold text-foreground leading-snug">
                Overdue Tasks From Previous Days
              </h3>
              <p className="text-[10.5px] sm:text-[11px] text-muted-foreground leading-snug">
                Incomplete tasks carried over ({totalOverdueMins >= 60 ? `${Math.floor(totalOverdueMins / 60)}h ${totalOverdueMins % 60 ? `${totalOverdueMins % 60}m` : ''}` : `${totalOverdueMins}m`} backlog)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="shrink-0 whitespace-nowrap py-1 px-2.5 sm:py-1.5 sm:px-3 rounded-lg sm:rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-[11px] sm:text-xs font-semibold transition flex items-center gap-1 border border-rose-500/30"
          >
            <span>Review Hub</span>
            <ChevronRight className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
          </button>
        </div>

        {/* Top 3 Overdue Task Previews */}
        <div className="space-y-2">
          {overdueTasks.slice(0, 3).map((task) => {
            const cat = categories.find((c) => c.id === task.categoryId);
            const overdueLabel = getDaysOverdue(task.dateId);

            return (
              <div
                data-completing={completion.isCompleting(task.id)}
                key={task.id}
                className="ui-enter-surface app-row flex items-center justify-between p-2 sm:p-2.5 gap-2 text-xs"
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
                      {isActivelyRepeatingTask(task) && (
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
                  className="whitespace-nowrap py-1 px-2 sm:px-2.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary text-[10.5px] sm:text-[11px] font-bold transition flex items-center gap-1 shrink-0"
                >
                  <span>Move Today</span>
                  <ArrowRight className="w-3 h-3 shrink-0" />
                </button>
              </div>
            );
          })}
        </div>

        {/* View all button if > 3 */}
        {overdueTasks.length > 3 && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="w-full py-1.5 sm:py-2 px-2.5 rounded-xl border border-dashed border-rose-500/30 text-rose-400 text-[11px] sm:text-xs font-semibold leading-snug hover:bg-rose-500/5 transition text-center"
          >
            + {overdueTasks.length - 3} more overdue tasks · Click to review all
          </button>
        )}
      </div>}
      </CssPresence>

      <OverdueReviewModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
      />
    </>
  );
}
