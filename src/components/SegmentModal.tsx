import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Hash, Loader2, Plus, Save, Trash2, X } from 'lucide-react';
import type { HabitDefinition, HabitType, NewTimeSegment, TimeSegment } from '../types/habits';

interface SegmentModalProps {
  isOpen: boolean;
  segment?: TimeSegment | null;
  onSave: (segment: NewTimeSegment) => Promise<void>;
  onUpdate?: (id: string, updates: Partial<TimeSegment>) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
  onClose: () => void;
  title?: string;
  description?: string;
  createLabel?: string;
}

function isValidTime(time: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}

function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

function createHabitId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `habit_${crypto.randomUUID()}`;
  }
  return `habit_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function createEmptyHabit(): HabitDefinition {
  return {
    id: createHabitId(),
    name: '',
    type: 'checkmark',
    allowSkipDays: false,
    skipDays: [],
    schedule: { type: 'daily' },
    state: { status: 'pending' },
  };
}

function cleanHabit(habit: HabitDefinition): HabitDefinition | null {
  const name = habit.name.trim();
  if (!name) return null;
  return {
    ...habit,
    name,
    targetAtLeast: habit.type === 'numerical' ? Math.max(0, habit.targetAtLeast ?? 1) : undefined,
    targetAtMost: habit.type === 'numerical' ? Math.max(habit.targetAtLeast ?? 1, habit.targetAtMost ?? habit.targetAtLeast ?? 1) : undefined,
    skipDays: habit.allowSkipDays ? habit.skipDays ?? [] : [],
    state: habit.type === 'numerical' ? { status: 'pending', value: habit.state.value ?? 0 } : { status: 'pending' },
  };
}

export function SegmentModal({
  isOpen,
  segment,
  onSave,
  onUpdate,
  onDelete,
  onClose,
  title,
  description = 'Name a time block and attach simple habits.',
  createLabel = 'Create',
}: SegmentModalProps) {
  const isEditMode = Boolean(segment);
  const [name, setName] = useState('');
  const [startTime, setStartTime] = useState('06:00');
  const [endTime, setEndTime] = useState('07:00');
  const [habits, setHabits] = useState<HabitDefinition[]>([createEmptyHabit()]);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;

    if (segment) {
      setName(segment.name);
      setStartTime(segment.startTime);
      setEndTime(segment.endTime);
      setHabits(segment.habits.length > 0 ? segment.habits : [createEmptyHabit()]);
    } else {
      setName('');
      setStartTime('06:00');
      setEndTime('07:00');
      setHabits([createEmptyHabit()]);
    }
    setError('');
  }, [isOpen, segment]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    if (isOpen) document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  function validate(): string | null {
    if (!name.trim()) return 'Segment name is required.';
    if (name.trim().length > 60) return 'Segment name must be 60 characters or less.';
    if (!isValidTime(startTime) || !isValidTime(endTime)) {
      return 'Use a valid start and end time.';
    }
    if (timeToMinutes(endTime) <= timeToMinutes(startTime)) {
      return 'End time must be later than start time.';
    }
    return null;
  }

  function updateHabit(index: number, updates: Partial<HabitDefinition>) {
    setHabits((current) =>
      current.map((habit, i) => {
        if (i !== index) return habit;
        const type = updates.type ?? habit.type;
        return {
          ...habit,
          ...updates,
          type,
          state: type === 'numerical' ? { status: 'pending', value: habit.state.value ?? 0 } : { status: 'pending' },
        };
      })
    );
  }

  function removeHabit(index: number) {
    setHabits((current) => {
      const next = current.filter((_, i) => i !== index);
      return next.length > 0 ? next : [createEmptyHabit()];
    });
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    setSaving(true);
    setError('');
    const cleanedHabits = habits
      .map(cleanHabit)
      .filter((habit): habit is HabitDefinition => Boolean(habit));

    try {
      if (isEditMode && segment) {
        if (!onUpdate) throw new Error('This segment cannot be updated here.');
        await onUpdate(segment.id, {
          name: name.trim(),
          startTime,
          endTime,
          habits: cleanedHabits,
        });
      } else {
        await onSave({
          name: name.trim(),
          startTime,
          endTime,
          habits: cleanedHabits,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save segment.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!segment || !onDelete) return;
    if (!confirm('Delete this time segment?')) return;

    setDeleting(true);
    setError('');
    try {
      await onDelete(segment.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete segment.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            key="habits-backdrop"
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-2xl"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />

          <motion.div
            key="habits-modal"
            role="dialog"
            aria-modal="true"
            aria-label={isEditMode ? 'Edit habit segment' : 'Add habit segment'}
            className="fixed inset-x-0 bottom-0 z-50 max-h-[92vh] overflow-hidden rounded-t-2xl border border-border bg-popover shadow-2xl sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
            initial={{ opacity: 0, y: 40, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
          >
            <div className="flex items-center justify-between border-b border-border px-5 pb-4 pt-5">
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  {title ?? (isEditMode ? 'Edit Segment' : 'New Segment')}
                </h2>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {description}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="max-h-[calc(92vh-73px)] overflow-y-auto px-5 py-4">
              <div className="flex flex-col gap-4">
                {error && (
                  <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-500">
                    {error}
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="segment-name" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Segment Name
                  </label>
                  <input
                    id="segment-name"
                    type="text"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    maxLength={60}
                    placeholder="Morning routine"
                    className="h-11 rounded-xl border border-border bg-muted/50 px-4 text-[15px] text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="segment-start" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Start
                    </label>
                    <input
                      id="segment-start"
                      type="time"
                      value={startTime}
                      onChange={(event) => setStartTime(event.target.value)}
                      className="h-11 rounded-xl border border-border bg-muted/50 px-3 text-[15px] text-foreground outline-none transition-colors focus:border-primary focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="segment-end" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      End
                    </label>
                    <input
                      id="segment-end"
                      type="time"
                      value={endTime}
                      onChange={(event) => setEndTime(event.target.value)}
                      className="h-11 rounded-xl border border-border bg-muted/50 px-3 text-[15px] text-foreground outline-none transition-colors focus:border-primary focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-3">
                    <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Habits
                    </label>
                    <button
                      type="button"
                      onClick={() => setHabits((current) => [...current, createEmptyHabit()])}
                      className="flex h-8 items-center justify-center gap-1 rounded-lg px-2 text-xs font-bold text-primary transition-colors hover:bg-primary/10"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </button>
                  </div>

                  <div className="flex flex-col gap-2">
                    {habits.map((habit, index) => (
                      <div key={habit.id} className="flex flex-col gap-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={habit.name}
                            onChange={(event) => updateHabit(index, { name: event.target.value })}
                            placeholder={index === 0 ? 'Workout, shower, breakfast...' : 'Another habit'}
                            className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-muted/50 px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
                          />
                          <button
                            type="button"
                            onClick={() => removeHabit(index)}
                            aria-label="Remove habit"
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-500"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="-mt-1 mb-1 rounded-xl border border-border/60 bg-background/35 p-2.5">
                        <div className="grid grid-cols-2 gap-2">
                          {(['checkmark', 'numerical'] as HabitType[]).map((type) => (
                            <button
                              key={type}
                              type="button"
                              onClick={() => updateHabit(index, { type })}
                              className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-[11px] font-bold capitalize transition-colors ${
                                habit.type === type
                                  ? 'bg-primary text-primary-foreground'
                                  : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                              }`}
                            >
                              {type === 'numerical' && <Hash className="h-3 w-3" />}
                              {type}
                            </button>
                          ))}
                        </div>

                        {habit.type === 'numerical' && (
                          <div className="mt-2 grid grid-cols-2 gap-2">
                            <input
                              type="number"
                              min={0}
                              value={habit.targetAtLeast ?? 1}
                              onChange={(event) => updateHabit(index, { targetAtLeast: Number(event.target.value) })}
                              aria-label="At least target"
                              className="h-9 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                            />
                            <input
                              type="number"
                              min={0}
                              value={habit.targetAtMost ?? habit.targetAtLeast ?? 1}
                              onChange={(event) => updateHabit(index, { targetAtMost: Number(event.target.value) })}
                              aria-label="At most target"
                              className="h-9 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                            />
                            <span className="col-span-2 text-[10px] font-semibold text-muted-foreground">
                              First value is atleast, second value is atmost.
                            </span>
                          </div>
                        )}

                        <label className="mt-2 flex items-center gap-2 text-[11px] font-semibold text-muted-foreground">
                          <input
                            type="checkbox"
                            checked={habit.allowSkipDays}
                            onChange={(event) => updateHabit(index, { allowSkipDays: event.target.checked })}
                            className="h-4 w-4 rounded border-border accent-primary"
                          />
                          Allow configured skip days without breaking streaks
                        </label>

                        {habit.allowSkipDays && (
                          <div className="mt-2 grid grid-cols-7 gap-1">
                            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, dayIndex) => {
                              const active = habit.skipDays?.includes(dayIndex) ?? false;
                              return (
                                <button
                                  key={`${day}-${dayIndex}`}
                                  type="button"
                                  onClick={() => updateHabit(index, {
                                    skipDays: active
                                      ? habit.skipDays?.filter((item) => item !== dayIndex)
                                      : [...(habit.skipDays ?? []), dayIndex],
                                  })}
                                  className={`h-8 rounded-lg text-[10px] font-bold ${
                                    active ? 'bg-primary text-primary-foreground' : 'bg-muted/60 text-muted-foreground'
                                  }`}
                                >
                                  {day}
                                </button>
                              );
                            })}
                          </div>
                        )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-3 pb-1 pt-2">
                  {isEditMode && onDelete && (
                    <button
                      type="button"
                      onClick={handleDelete}
                      disabled={saving || deleting}
                      aria-label="Delete segment"
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/5 text-rose-500 transition-colors hover:bg-rose-500/10 disabled:opacity-50"
                    >
                      {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={saving || deleting}
                    className="h-12 flex-1 rounded-xl border border-border text-xs font-bold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving || deleting}
                    className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary text-xs font-bold text-primary-foreground shadow-lg shadow-primary/25 transition-colors hover:bg-primary/95 disabled:opacity-50"
                  >
                    {saving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : isEditMode ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    {isEditMode ? 'Update' : createLabel}
                  </button>
                </div>
              </div>
            </form>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
