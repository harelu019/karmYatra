import * as React from 'react';
import { useState, useMemo } from 'react';
import { format, addDays } from 'date-fns';
import { Reorder, motion, AnimatePresence } from 'framer-motion';
import {
  Inbox,
  Calendar,
  ArrowRight,
  Sun,
  CheckCircle2,
  Trash2,
  Tag,
  Clock,
  Sparkles,
  GripVertical,
  Check,
} from 'lucide-react';
import { useTasks } from '@/hooks/useTasks';
import { useCategories } from '@/hooks/useCategories';
import { SegmentTask } from '@/types/tasks';
import { SmartCaptureInput } from '@/components/capture/SmartCaptureInput';
import { TaskInspectorDrawer } from '@/components/today/TaskInspectorDrawer';
import { fireConfettiAtEvent } from '@/lib/confetti';
import { toast } from 'sonner';

export default function InboxPage() {
  const { inboxTasks, toggleTaskStatus, editTask, deleteTask, reorderTasks, addTask } = useTasks();
  const { categories } = useCategories();
  const [inspectingTask, setInspectingTask] = useState<SegmentTask | null>(null);

  const pendingInboxTasks = useMemo(() => {
    return inboxTasks.filter((t) => t.status === 'pending');
  }, [inboxTasks]);

  const todayDateId = format(new Date(), 'yyyy-MM-dd');
  const tomorrowDateId = format(addDays(new Date(), 1), 'yyyy-MM-dd');

  const handleMoveToToday = async (task: SegmentTask, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await editTask(task.id, {
        dateId: todayDateId,
        isInbox: false,
      });
      toast.success(`Moved "${task.title}" to Today`);
    } catch {
      toast.error('Failed to move task');
    }
  };

  const handleMoveToTomorrow = async (task: SegmentTask, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await editTask(task.id, {
        dateId: tomorrowDateId,
        isInbox: false,
      });
      toast.success(`Moved "${task.title}" to Tomorrow`);
    } catch {
      toast.error('Failed to move task');
    }
  };

  const handleToggle = (taskId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    fireConfettiAtEvent(e.nativeEvent);
    toggleTaskStatus(taskId);
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 select-none">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-border/50">
        <div>
          <div className="flex items-center gap-2">
            <Inbox className="w-5 h-5 text-primary" />
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              Inbox
            </h1>
            <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-primary/15 text-primary tabular-nums">
              {pendingInboxTasks.length}
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Capture thoughts, tasks, and ideas here without dates. Triage them to Today or Tomorrow when ready.
          </p>
        </div>
      </div>

      {/* Smart Quick Capture Input */}
      <div className="relative">
        <SmartCaptureInput
          placeholder="Capture an inbox task (@today, ~30m, #physics, !1)..."
          defaultDateId="inbox"
          onAddTask={addTask}
          autoFocus={false}
          className="bg-card/70 border-border/70 shadow-xs"
        />
      </div>

      {/* Task List */}
      <div className="space-y-2">
        {pendingInboxTasks.length === 0 ? (
          <div className="py-16 text-center rounded-2xl border border-dashed border-border/60 bg-muted/10 space-y-2">
            <div className="w-10 h-10 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto mb-2">
              <Sparkles className="w-5 h-5" />
            </div>
            <p className="text-sm font-bold text-foreground">Inbox Zero Achieved!</p>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto">
              Everything in your brain is organized or scheduled. Enjoy the mental peace or capture a new thought above.
            </p>
          </div>
        ) : (
          <Reorder.Group
            axis="y"
            values={pendingInboxTasks}
            onReorder={reorderTasks}
            className="space-y-2"
          >
            {pendingInboxTasks.map((task) => {
              const category = categories.find((c) => c.id === task.categoryId);
              return (
                <Reorder.Item
                  key={task.id}
                  value={task}
                  id={task.id}
                  className="group relative flex items-center justify-between gap-3 p-3.5 rounded-xl border border-border/70 bg-card/70 hover:border-primary/40 hover:bg-card transition-all cursor-pointer shadow-xs"
                  onClick={() => setInspectingTask(task)}
                >
                  {/* Left: Drag Handle + Checkbox + Title */}
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div
                      className="hidden sm:flex text-muted-foreground/40 group-hover:text-muted-foreground cursor-grab active:cursor-grabbing p-0.5 -ml-1 transition-colors"
                      title="Drag to reorder"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <GripVertical className="w-3.5 h-3.5" />
                    </div>

                    <button
                      type="button"
                      onClick={(e) => handleToggle(task.id, e)}
                      className="w-4 h-4 rounded-md border border-border/80 hover:border-primary flex items-center justify-center transition-all shrink-0"
                    >
                      <Check className="w-3 h-3 opacity-0 group-hover:opacity-40" />
                    </button>

                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="text-xs sm:text-sm font-medium text-foreground tracking-tight truncate">
                        {task.title}
                      </span>

                      <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                        {category && (
                          <span className="flex items-center gap-1 text-[10px] font-semibold text-muted-foreground">
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: category.color || '#6366f1' }}
                            />
                            {category.name}
                          </span>
                        )}

                        {task.priority === 1 && (
                          <span className="text-[10px] font-bold text-rose-500 bg-rose-500/10 px-1.5 py-0.2 rounded border border-rose-500/20">
                            !1 High
                          </span>
                        )}

                        {task.estimatedMinutes && (
                          <span className="text-[10px] text-muted-foreground flex items-center gap-0.5">
                            <Clock className="w-2.5 h-2.5" /> {task.estimatedMinutes}m
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right: 1-Click Triage Actions */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => handleMoveToToday(task, e)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground transition-all shadow-xs"
                      title="Move task to Today"
                    >
                      <Sun className="w-3 h-3" />
                      <span className="hidden sm:inline">Today</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => handleMoveToTomorrow(task, e)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground transition-all border border-border/50"
                      title="Move task to Tomorrow"
                    >
                      <Calendar className="w-3 h-3" />
                      <span className="hidden sm:inline">Tomorrow</span>
                    </button>
                  </div>
                </Reorder.Item>
              );
            })}
          </Reorder.Group>
        )}
      </div>

      {/* Task Inspector Drawer */}
      <TaskInspectorDrawer
        task={inspectingTask}
        isOpen={Boolean(inspectingTask)}
        onClose={() => setInspectingTask(null)}
      />
    </div>
  );
}
