import { useActivityDay } from '@/hooks/useActivityDay';
import * as React from 'react';
import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Clock, Check, Plus, Tag, Sparkles, BookOpen } from 'lucide-react';
import { useCategories } from '@/hooks/useCategories';
import { useTasks } from '@/hooks/useTasks';
import { getLocalTodayId } from '@/utils/localDate';
import { SegmentTask } from '@/types/tasks';
import { fireConfettiAtEvent } from '@/lib/confetti';

interface AssignUntrackedModalProps {
  isOpen: boolean;
  onClose: () => void;
  untrackedSeconds: number;
  onAssign: (taskId: string, durationSeconds: number, title?: string, categoryId?: string | null) => Promise<void>;
}

const PRESET_DURATIONS = [15, 25, 30, 45, 60, 90];

export function AssignUntrackedModal({
  isOpen,
  onClose,
  untrackedSeconds,
  onAssign,
}: AssignUntrackedModalProps) {
  const { todayId: activityTodayId } = useActivityDay();
  const { todayTasks, addTask } = useTasks();
  const { categories } = useCategories();

  const defaultMinutes = Math.max(1, Math.round(untrackedSeconds / 60));
  const [minutes, setMinutes] = useState<number>(defaultMinutes);
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');
  const [newTitle, setNewTitle] = useState<string>('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const availableTasks = React.useMemo(() => {
    return todayTasks.filter((t) => t.status === 'pending');
  }, [todayTasks]);

  useEffect(() => {
    if (isOpen) {
      const calcMins = Math.max(1, Math.round(untrackedSeconds / 60));
      setMinutes(calcMins);
      if (availableTasks.length > 0) {
        setSelectedTaskId(availableTasks[0].id);
        setSelectedCategoryId(availableTasks[0].categoryId || '');
        setMode('existing');
      } else {
        setMode('new');
        setSelectedTaskId('');
      }
    }
  }, [isOpen, untrackedSeconds, availableTasks.length]);

  const handleTaskSelect = (task: SegmentTask) => {
    setSelectedTaskId(task.id);
    setSelectedCategoryId(task.categoryId || '');
  };

  const handleSave = async (e: React.MouseEvent) => {
    setIsSubmitting(true);
    try {
      const finalDurationSeconds = Math.max(60, minutes * 60);

      if (mode === 'existing' && selectedTaskId) {
        const found = availableTasks.find((t) => t.id === selectedTaskId);
        await onAssign(
          selectedTaskId,
          finalDurationSeconds,
          found?.title,
          selectedCategoryId || found?.categoryId
        );
      } else {
        const titleToUse = newTitle.trim() || 'Focus Session';
        const created = await addTask({
          title: titleToUse,
          dateId: activityTodayId,
          segmentId: '',
          segmentName: '',
          categoryId: selectedCategoryId || undefined,
          estimatedMinutes: minutes,
        });
        const createdId = (created as any)?.id || '';
        await onAssign(createdId, finalDurationSeconds, titleToUse, selectedCategoryId || null);
      }

      fireConfettiAtEvent(e.nativeEvent);
      onClose();
    } catch (err) {
      console.error('Failed to assign untracked time:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg w-[95vw] rounded-3xl border border-border/70 bg-card p-0 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-border/50 bg-card/95">
          <div className="flex items-center gap-2.5 text-primary mb-1">
            <div className="p-2 rounded-xl bg-primary/10 text-primary">
              <Clock className="w-4 h-4 animate-pulse" />
            </div>
            <DialogTitle className="text-base sm:text-lg font-bold">
              Assign Untracked Focus Time
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs text-muted-foreground leading-relaxed">
            You completed focused work without an active timer. Log this session so your calendar and focus insights reflect your effort.
          </DialogDescription>
        </DialogHeader>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Duration Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Time to Log
              </Label>
              <span className="font-mono text-xs font-bold text-primary">
                {minutes} minutes ({Math.round((minutes / 60) * 10) / 10}h)
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Input
                  type="number"
                  min="1"
                  max="720"
                  value={minutes}
                  onChange={(e) => setMinutes(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="font-mono text-sm font-bold pr-14 h-10 rounded-xl"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
                  mins
                </span>
              </div>
            </div>

            {/* Quick Presets */}
            <div className="flex flex-wrap gap-1.5 pt-1">
              {PRESET_DURATIONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setMinutes(preset)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all border ${
                    minutes === preset
                      ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                      : 'border-border/60 bg-muted/30 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {preset}m
                </button>
              ))}
            </div>
          </div>

          {/* Mode Switcher Tabs */}
          <div className="flex rounded-xl bg-muted/50 p-1 border border-border/50 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setMode('existing')}
              className={`flex-1 py-2 rounded-lg transition-all ${
                mode === 'existing'
                  ? 'bg-card text-foreground shadow-xs font-bold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Choose Existing Task
            </button>
            <button
              type="button"
              onClick={() => setMode('new')}
              className={`flex-1 py-2 rounded-lg transition-all ${
                mode === 'new'
                  ? 'bg-card text-foreground shadow-xs font-bold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              + Create New Task
            </button>
          </div>

          {/* Existing Task Selection */}
          {mode === 'existing' ? (
            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Select Active Task
              </Label>
              <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1 rounded-2xl border border-border/60 p-2 bg-muted/20">
                {availableTasks.length === 0 ? (
                  <div className="py-6 text-center">
                    <p className="text-xs font-semibold text-muted-foreground">
                      No pending tasks found.
                    </p>
                    <button
                      type="button"
                      onClick={() => setMode('new')}
                      className="mt-2 text-xs font-bold text-primary hover:underline"
                    >
                      Switch to create a new task
                    </button>
                  </div>
                ) : (
                  availableTasks.map((t) => {
                    const category = categories.find((c) => c.id === t.categoryId);
                    const isSelected = selectedTaskId === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handleTaskSelect(t)}
                        className={`w-full flex items-center justify-between text-left p-2.5 rounded-xl text-xs transition-all border ${
                          isSelected
                            ? 'bg-primary/15 text-foreground border-primary/40 font-bold shadow-xs'
                            : 'border-transparent hover:bg-muted/50 text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          {category && (
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: category.color || '#6366f1' }}
                            />
                          )}
                          <span className="truncate">{t.title}</span>
                        </div>
                        {isSelected && <Check className="w-4 h-4 shrink-0 text-primary ml-2" />}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            /* New Task Creation */
            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                New Task Title
              </Label>
              <Input
                placeholder="e.g. Design work, reading, or personal project"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="h-10 text-sm rounded-xl font-medium"
                autoFocus
              />
            </div>
          )}

          {/* Category / Subject Selection */}
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5" /> Focus Category
            </Label>
            <div className="flex flex-wrap gap-1.5">
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(selectedCategoryId === c.id ? '' : c.id)}
                  className={`text-xs px-3 py-1.5 rounded-full border transition-all flex items-center gap-1.5 ${
                    selectedCategoryId === c.id
                      ? 'border-primary bg-primary/20 text-primary font-bold shadow-xs'
                      : 'border-border/60 bg-muted/30 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: c.color || '#6366f1' }}
                  />
                  {c.name}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Sticky Footer */}
        <DialogFooter className="px-6 py-4 border-t border-border/50 bg-card/95 flex items-center justify-between sm:justify-between">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={isSubmitting} className="rounded-xl">
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={handleSave}
            disabled={
              isSubmitting ||
              (mode === 'new' && !newTitle.trim()) ||
              (mode === 'existing' && !selectedTaskId)
            }
            className="gap-1.5 font-bold rounded-xl shadow-md shadow-primary/20"
          >
            <Check className="w-4 h-4" />
            <span>Log {minutes}m Focus</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
