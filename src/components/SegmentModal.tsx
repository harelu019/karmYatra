import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Loader2, Plus, Save, Trash2, X } from 'lucide-react';
import type { NewTimeSegment, TimeSegment } from '../types/habits';

interface SegmentModalProps {
  isOpen: boolean;
  segment?: TimeSegment | null;
  onSave: (segment: NewTimeSegment) => Promise<void>;
  onUpdate: (id: string, updates: Partial<TimeSegment>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onClose: () => void;
}

function isValidTime(time: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}

function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

export function SegmentModal({
  isOpen,
  segment,
  onSave,
  onUpdate,
  onDelete,
  onClose,
}: SegmentModalProps) {
  const isEditMode = Boolean(segment);
  const [name, setName] = useState('');
  const [startTime, setStartTime] = useState('06:00');
  const [endTime, setEndTime] = useState('07:00');
  const [habits, setHabits] = useState<string[]>(['']);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;

    if (segment) {
      setName(segment.name);
      setStartTime(segment.startTime);
      setEndTime(segment.endTime);
      setHabits(segment.habits.length > 0 ? segment.habits : ['']);
    } else {
      setName('');
      setStartTime('06:00');
      setEndTime('07:00');
      setHabits(['']);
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

  function updateHabit(index: number, value: string) {
    setHabits((current) => current.map((habit, i) => (i === index ? value : habit)));
  }

  function removeHabit(index: number) {
    setHabits((current) => {
      const next = current.filter((_, i) => i !== index);
      return next.length > 0 ? next : [''];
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
    const cleanedHabits = habits.map((habit) => habit.trim()).filter(Boolean);

    try {
      if (isEditMode && segment) {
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
    if (!segment) return;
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
                  {isEditMode ? 'Edit Segment' : 'New Segment'}
                </h2>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Name a time block and attach simple habits.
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
                      onClick={() => setHabits((current) => [...current, ''])}
                      className="flex h-8 items-center justify-center gap-1 rounded-lg px-2 text-xs font-bold text-primary transition-colors hover:bg-primary/10"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </button>
                  </div>

                  <div className="flex flex-col gap-2">
                    {habits.map((habit, index) => (
                      <div key={index} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={habit}
                          onChange={(event) => updateHabit(index, event.target.value)}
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
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-3 pb-1 pt-2">
                  {isEditMode && (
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
                    {isEditMode ? 'Update' : 'Create'}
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

