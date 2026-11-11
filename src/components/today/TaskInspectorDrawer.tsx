import { useActivityDay } from '@/hooks/useActivityDay';
import * as React from 'react';
import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Play,
  CheckCircle2,
  Clock,
  Tag,
  AlertCircle,
  Trash2,
  Plus,
  Save,
  Calendar,
  FileText,
  ListChecks,
  Sun,
  Repeat,
} from 'lucide-react';
import { useLocation } from 'wouter';
import { SegmentTask, TaskPriority, TaskRecurrence, RecurrenceEditScope } from '@/types/tasks';
import { useTasks } from '@/hooks/useTasks';
import { useCategories } from '@/hooks/useCategories';
import { useGoals } from '@/hooks/useGoals';
import { getTodayId } from '@/hooks/useHabits';
import { getRecurrenceLabel } from '@/utils/taskRecurrence';
import { DurationDialModal } from '@/components/modals/DurationDialModal';
import { RecurrencePickerModal } from '@/components/modals/RecurrencePickerModal';
import { CategoryManagerModal } from '@/components/modals/CategoryManagerModal';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { toast } from '@/lib/toast';
import { useSettings } from '@/context/SettingsContext';
import { requestFocusNotificationPermission } from '@/lib/platform/notifications';

interface TaskInspectorDrawerProps {
  task: SegmentTask | null;
  isOpen: boolean;
  onClose: () => void;
}

export function TaskInspectorDrawer({ task: initialTask, isOpen, onClose }: TaskInspectorDrawerProps) {
  const { todayId: activityTodayId } = useActivityDay();
  const [, setLocation] = useLocation();
  const { allTasks, editTaskRecurrence, editTask, deleteTask, addSubtask, toggleSubtask, deleteSubtask } = useTasks();
  const task = initialTask ? allTasks.find((item) => item.id === initialTask.id) ?? initialTask : null;
  const { categories } = useCategories();
  const { goals } = useGoals();
  const { settings } = useSettings();

  const [title, setTitle] = useState('');
  const [estimatedMinutes, setEstimatedMinutes] = useState<number>(25);
  const [scheduledTime, setScheduledTime] = useState('');
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [reminderMinutesBefore, setReminderMinutesBefore] = useState<5 | 15 | 30>(5);
  const [priority, setPriority] = useState<TaskPriority | undefined>(undefined);
  const [categoryId, setCategoryId] = useState<string>('');
  const [goalId, setGoalId] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [isDurationModalOpen, setIsDurationModalOpen] = useState(false);
  const [isRecurrenceModalOpen, setIsRecurrenceModalOpen] = useState(false);
  const [repeatScope, setRepeatScope] = useState<RecurrenceEditScope>('future');
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);

  useEffect(() => {
    if (task) {
      setTitle(task.title || '');
      setEstimatedMinutes(task.estimatedMinutes || 25);
      setScheduledTime(task.scheduledTime || '');
      setReminderEnabled(Boolean(task.reminderEnabled));
      setReminderMinutesBefore(task.reminderMinutesBefore ?? settings.taskReminderMinutesBefore);
      setPriority(task.priority);
      setCategoryId(task.categoryId || '');
      setGoalId(task.goalId || '');
      setNotes(task.notes || '');
      setNewSubtaskTitle('');
    }
  }, [task, settings.taskReminderMinutesBefore]);

  useEffect(() => { setRepeatScope('future'); }, [task?.id]);

  if (!task) return null;

  const handleSave = async () => {
    try {
      await editTask(task.id, {
        title: title.trim() || task.title,
        estimatedMinutes: Math.max(1, estimatedMinutes),
        priority: priority ?? null,
        categoryId: categoryId || null,
        goalId: goalId || null,
        notes: notes.trim() || null,
        scheduledTime: scheduledTime || null,
        reminderEnabled,
        reminderMinutesBefore,
      });
      toast.success('Task updated');
    } catch {
      toast.error('Failed to update task');
    }
  };

  const saveReminder = async (enabled: boolean, leadTime: 5 | 15 | 30) => {
    try {
      await editTask(task.id, { reminderEnabled: enabled, reminderMinutesBefore: leadTime });
    } catch {
      toast.error('Could not save this reminder');
    }
  };

  const handleAddSubtask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubtaskTitle.trim()) return;
    try {
      await addSubtask(task.id, newSubtaskTitle.trim());
      setNewSubtaskTitle('');
    } catch {
      toast.error('Failed to add subtask');
    }
  };

  const handleStartFocus = async () => {
    try {
      await editTask(task.id, {});
      onClose();
      setLocation(`/focus?taskId=${task.id}`);
    } catch {
      toast.error('Could not prepare this task for focus');
    }
  };

  const handleMoveTo = async (destination: 'today' | 'tomorrow') => {
    try {
      if (destination === 'today') {
        const todayId = activityTodayId;
        await editTask(task.id, { dateId: todayId, isInbox: false });
        toast.success('Moved to Today');
      } else if (destination === 'tomorrow') {
        const [y, m, d] = activityTodayId.split('-').map(Number);
        const next = new Date(y, m - 1, d);
        next.setDate(next.getDate() + 1);
        const tomorrowId = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
        await editTask(task.id, { dateId: tomorrowId, isInbox: false });
        toast.success('Moved to Tomorrow');
      }
    } catch {
      toast.error('Failed to move task');
    }
  };

  const handleDelete = async () => {
    if (confirm('Move this task to Trash? You can restore it later.')) {
      await deleteTask(task.id);
      onClose();
      toast.success('Task moved to Trash');
    }
  };

  const todayId = activityTodayId;
  const [y, m, d] = todayId.split('-').map(Number);
  const next = new Date(y, m - 1, d);
  next.setDate(next.getDate() + 1);
  const tomorrowId = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;

  const currentDestination = task.dateId === tomorrowId
    ? 'tomorrow'
    : 'today';

  const subtasks = task.subtasks || [];
  const completedSubtasks = subtasks.filter((s) => s.completed).length;

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/40 surface-tint-xs"
          />

          {/* Drawer content */}
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Task details"
            initial={{ x: 420 }}
            animate={{ x: 0 }}
            exit={{ x: 420 }}
            transition={{ type: 'spring', stiffness: 350, damping: 35 }}
            className="app-glass-surface app-popup-surface relative w-full max-w-md bg-card border-l border-border h-full shadow-2xl flex flex-col z-10 select-none overflow-hidden"
          >
            {/* Header */}
            <div className="p-4 border-b border-border/60 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" /> Task Inspector
              </span>
              <button
                type="button"
                onClick={onClose}
                className="p-1 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Focus Launcher Button */}
              <button
                type="button"
                onClick={handleStartFocus}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-primary text-primary-foreground font-bold text-xs shadow-md shadow-primary/20 hover:bg-primary/90 transition-all active:scale-98"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Launch Focus Session on This Task</span>
              </button>

              {/* Destination Switcher */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Assigned To
                </Label>
                <div className="app-glass-surface flex rounded-xl bg-muted/60 p-1 border border-border/50 text-xs font-semibold gap-1">
                  <button
                    type="button"
                    onClick={() => handleMoveTo('today')}
                    className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg transition-all ${
                      currentDestination === 'today'
                        ? 'bg-card text-foreground shadow-xs font-bold border border-border/40'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5 text-amber-500" />
                    <span>Today</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMoveTo('tomorrow')}
                    className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg transition-all ${
                      currentDestination === 'tomorrow'
                        ? 'bg-card text-foreground shadow-xs font-bold border border-border/40'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Calendar className="w-3.5 h-3.5 text-primary" />
                    <span>Tomorrow</span>
                  </button>
                </div>
              </div>

              {/* Title input */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Title
                </Label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onBlur={handleSave}
                  className="font-semibold text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Scheduled start
                </Label>
                <Input
                  type="time"
                  value={scheduledTime}
                  onChange={(event) => setScheduledTime(event.target.value)}
                  onBlur={handleSave}
                  className="font-mono text-sm"
                />
                <p className="text-[11px] text-muted-foreground">Set a time to place this task on Schedule.</p>
              </div>

              <div className="app-glass-surface rounded-xl border border-border/60 bg-muted/20 p-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <Label htmlFor={`task-reminder-${task.id}`} className="text-xs font-semibold">Remind me before this task</Label>
                    <p className="mt-1 text-[11px] text-muted-foreground">Uses the scheduled start. Reminders run while Karmyatra is open.</p>
                  </div>
                  <input
                    id={`task-reminder-${task.id}`}
                    type="checkbox"
                    checked={reminderEnabled}
                    onChange={(event) => {
                      const enabled = event.target.checked;
                      setReminderEnabled(enabled);
                      if (enabled && settings.taskRemindersEnabled) void requestFocusNotificationPermission().catch(() => false);
                      void saveReminder(enabled, reminderMinutesBefore);
                    }}
                    className="h-4 w-4 accent-primary"
                  />
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <span className="text-[11px] text-muted-foreground">Remind me</span>
                  <select
                    value={reminderMinutesBefore}
                    onChange={(event) => {
                      const leadTime = Number(event.target.value) as 5 | 15 | 30;
                      setReminderMinutesBefore(leadTime);
                      void saveReminder(reminderEnabled, leadTime);
                    }}
                    className="rounded-lg border border-border/60 bg-card px-2.5 py-1.5 text-xs text-foreground"
                    aria-label="Task reminder lead time"
                  >
                    <option value={5}>5 minutes before</option>
                    <option value={15}>15 minutes before</option>
                    <option value={30}>30 minutes before</option>
                  </select>
                </div>
                {!settings.taskRemindersEnabled && <p className="mt-2 text-[10px] text-amber-300">Turn on Scheduled task reminders in Settings → Audio & Alerts to receive it.</p>}
              </div>

              {/* Estimate & Actual Time */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" /> Estimate (min)
                    </Label>
                    <button
                      type="button"
                      onClick={() => setIsDurationModalOpen(true)}
                      className="text-[10px] text-amber-500 hover:text-amber-400 font-bold"
                    >
                      Rotary Dial
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      min="1"
                      max="600"
                      value={estimatedMinutes}
                      onChange={(e) => setEstimatedMinutes(parseInt(e.target.value, 10) || 25)}
                      onBlur={handleSave}
                      className="font-mono text-sm font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => setIsDurationModalOpen(true)}
                      className="h-9 px-2.5 rounded-lg border border-border/60 bg-muted/30 text-amber-500 hover:bg-amber-500/10 transition shrink-0"
                      title="Open interactive duration dial"
                    >
                      <Clock className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Actual Logged
                  </Label>
                  <div className="app-glass-surface h-9 px-3 rounded-md bg-muted/40 border border-border/50 flex items-center font-mono text-sm font-bold text-foreground">
                    {task.actualMinutes || 0} mins
                  </div>
                </div>
              </div>

              {(task.recurrence || task.recurrenceSeriesId) && <div className="space-y-1.5">
                <Label htmlFor="repeat-edit-scope" className="text-xs text-muted-foreground">Apply repeat changes to</Label>
                <select id="repeat-edit-scope" value={repeatScope} onChange={(event) => setRepeatScope(event.target.value as RecurrenceEditScope)} className="w-full rounded-xl border border-border bg-background p-2 text-sm">
                  <option value="occurrence">Only this occurrence</option>
                  <option value="future">This and future occurrences</option>
                  <option value="series">Entire series</option>
                </select>
              </div>}
              {/* Recurrence Pattern */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                    <Repeat className="w-3.5 h-3.5" /> Recurrence Pattern
                  </Label>
                  <button
                    type="button"
                    onClick={() => setIsRecurrenceModalOpen(true)}
                    className="text-[10px] text-purple-400 hover:text-purple-300 font-bold"
                  >
                    Configure
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setIsRecurrenceModalOpen(true)}
                  className="w-full p-2.5 rounded-xl border border-border/60 bg-muted/20 hover:bg-muted/40 text-left text-xs transition flex items-center justify-between"
                >
                  <span className="text-foreground font-semibold">
                    {getRecurrenceLabel(task.recurrence)}
                  </span>
                  <span className="text-[10px] text-purple-400 font-bold bg-purple-500/15 px-2 py-0.5 rounded-md">
                    {task.recurrence ? 'Active Rule' : 'Set Rule'}
                  </span>
                </button>
              </div>

              {/* Priority */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Priority
                </Label>
                <div className="flex gap-2">
                  {[
                    { val: 1, label: '!1 High', color: 'border-rose-500 text-rose-500 bg-rose-500/10' },
                    { val: 2, label: '!2 Med', color: 'border-amber-500 text-amber-500 bg-amber-500/10' },
                    { val: 3, label: '!3 Low', color: 'border-blue-500 text-blue-500 bg-blue-500/10' },
                  ].map((p) => (
                    <button
                      key={p.val}
                      type="button"
                      onClick={() => {
                        const next = priority === p.val ? undefined : (p.val as TaskPriority);
                        setPriority(next);
                        editTask(task.id, { priority: next ?? null });
                      }}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                        priority === p.val
                          ? `${p.color} shadow-xs`
                          : 'border-border/60 bg-muted/30 text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Goal Link */}
              <div className="space-y-1.5">
                <Label htmlFor="task-goal-link" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Supports a goal</Label>
                <select
                  id="task-goal-link"
                  value={goalId}
                  onChange={(event) => {
                    const next = event.target.value;
                    setGoalId(next);
                    void editTask(task.id, { goalId: next || null }).then(() => toast.success(next ? 'Task linked to goal' : 'Goal link removed')).catch(() => toast.error('Could not update goal link'));
                  }}
                  className="h-10 w-full rounded-xl border border-border/60 bg-background/55 px-3 text-sm text-foreground outline-none transition focus:border-primary/50 focus:ring-2 focus:ring-primary/15"
                >
                  <option value="">No goal linked</option>
                  {goals.filter((item) => item.status === 'active' || item.id === task.goalId).map((item) => <option key={item.id} value={item.id}>{item.status === 'active' ? item.title : `${item.title} (inactive)`}</option>)}
                </select>
                <p className="text-[10px] text-muted-foreground">Link this task to an outcome so it appears in the goal’s supporting work.</p>
              </div>

              {/* Category */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5" /> Category
                  </Label>
                  <button
                    type="button"
                    onClick={() => setIsCategoryModalOpen(true)}
                    className="text-[10px] text-purple-400 hover:text-purple-300 font-bold"
                  >
                    + Manage
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {categories.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        const next = categoryId === c.id ? '' : c.id;
                        setCategoryId(next);
                        editTask(task.id, { categoryId: next || null });
                      }}
                      className={`text-xs px-2.5 py-1 rounded-full border transition-all flex items-center gap-1.5 ${
                        categoryId === c.id
                          ? 'border-primary bg-primary/20 text-primary font-bold shadow-xs'
                          : 'border-border/60 bg-muted/30 text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: c.color || '#6366f1' }} />
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Subtasks Checklist */}
              <div className="space-y-2 pt-2 border-t border-border/50">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                    <ListChecks className="w-3.5 h-3.5" /> Subtasks Checklist
                  </Label>
                  {subtasks.length > 0 && (
                    <span className="text-[10px] font-bold text-muted-foreground tabular-nums">
                      {completedSubtasks}/{subtasks.length}
                    </span>
                  )}
                </div>

                <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                  {subtasks.map((st) => (
                    <div
                      key={st.id}
                      className="app-glass-surface flex items-center justify-between p-2 rounded-lg bg-muted/30 border border-border/40 text-xs group"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSubtask(task.id, st.id)}
                        className="flex items-center gap-2 text-left flex-1 min-w-0"
                      >
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                            st.completed
                              ? 'bg-primary border-primary text-primary-foreground'
                              : 'border-border/80'
                          }`}
                        >
                          {st.completed && <CheckCircle2 className="w-3 h-3" />}
                        </span>
                        <span className={`truncate ${st.completed ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                          {st.title}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => deleteSubtask(task.id, st.id)}
                        className="opacity-0 group-hover:opacity-100 p-1 text-muted-foreground hover:text-destructive transition-all"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <form onSubmit={handleAddSubtask} className="flex gap-1.5 mt-2">
                  <Input
                    placeholder="+ Add subtask..."
                    value={newSubtaskTitle}
                    onChange={(e) => setNewSubtaskTitle(e.target.value)}
                    className="text-xs h-8"
                  />
                  <Button type="submit" size="sm" variant="secondary" className="h-8 px-2.5 text-xs">
                    Add
                  </Button>
                </form>
              </div>

              {/* Task Notes / Scratchpad */}
              <div className="space-y-1.5 pt-2 border-t border-border/50">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Notes & Equations
                </Label>
                <Textarea
                  placeholder="Notes, problem numbers, formulas..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  onBlur={handleSave}
                  rows={4}
                  className="text-xs font-mono resize-none leading-relaxed"
                />
              </div>
            </div>

            {/* Footer */}
            <div className="app-glass-surface p-4 border-t border-border/60 flex items-center justify-between bg-muted/20">
              <button
                type="button"
                onClick={handleDelete}
                className="flex items-center gap-1.5 text-xs font-semibold text-destructive/80 hover:text-destructive transition-colors"
              >
                <Trash2 className="w-4 h-4" /> Delete Task
              </button>

              <Button size="sm" onClick={onClose} className="text-xs">
                Done
              </Button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Spotlight Modals */}
      {task && (
        <>
          <DurationDialModal
            isOpen={isDurationModalOpen}
            initialMinutes={estimatedMinutes}
            onClose={() => setIsDurationModalOpen(false)}
            onSave={(mins) => {
              setEstimatedMinutes(mins);
              editTask(task.id, { estimatedMinutes: mins });
            }}
          />

          <RecurrencePickerModal
            isOpen={isRecurrenceModalOpen}
            initialRecurrence={task.recurrence}
            onClose={() => setIsRecurrenceModalOpen(false)}
            onSave={(rec) => {
              void editTaskRecurrence(task.id, rec ?? null, task.recurrence || task.recurrenceSeriesId ? repeatScope : 'series').then(() => toast.success('Repeat schedule updated')).catch((error) => toast.error(error instanceof Error ? error.message : 'Could not update repeat schedule'));
            }}
          />

          <CategoryManagerModal
            isOpen={isCategoryModalOpen}
            selectedCategoryId={categoryId}
            onClose={() => setIsCategoryModalOpen(false)}
            onSelectCategory={(catId) => {
              setCategoryId(catId || '');
              editTask(task.id, { categoryId: catId || null });
            }}
          />
        </>
      )}
    </AnimatePresence>
  );
}
