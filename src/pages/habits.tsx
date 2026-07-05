import { useEffect, useMemo, useState } from 'react';
import { addDays, format } from 'date-fns';
import { AnimatePresence, motion } from 'framer-motion';
import { toast } from 'sonner';
import { Navbar } from '@/components/Navbar';
import { AllDayHabits } from '@/components/AllDayHabits';
import { HabitCreator } from '@/components/HabitCreator';
import { HabitsTimeline } from '@/components/HabitsTimeline';
import { SegmentModal } from '@/components/SegmentModal';
import { WishlistHabits } from '@/components/WishlistHabits';
import { useHabits } from '@/hooks/useHabits';
import type {
  DayTemplate,
  HabitDefinition,
  HabitState,
  NewTimeSegment,
  SegmentTemplate,
  TimeSegment,
} from '@/types/habits';
import { CalendarDays, ChevronDown, CopyPlus, LayoutTemplate, Plus, Save, Trash2 } from 'lucide-react';

function dateIdFromOffset(offset: number): string {
  return format(addDays(new Date(), offset), 'yyyy-MM-dd');
}

function formatTemplateTime(template: SegmentTemplate): string {
  return `${template.startTime} - ${template.endTime}`;
}

function wishlistHabitDefinition(name: string): HabitDefinition {
  return {
    id: `wishlist_${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
    name: name.trim(),
    type: 'checkmark',
    allowSkipDays: false,
    skipDays: [],
    schedule: { type: 'daily' },
    state: { status: 'pending' },
  };
}

export default function Habits() {
  const [dayOffset, setDayOffset] = useState(0);
  const selectedDateId = useMemo(() => dateIdFromOffset(dayOffset), [dayOffset]);
  const selectedDate = useMemo(() => addDays(new Date(), dayOffset), [dayOffset]);

  const {
    segments,
    allDayHabits,
    wishlistHabits,
    segmentTemplates,
    dayTemplates,
    loading,
    templatesLoading,
    error,
    createSegment,
    updateSegment,
    deleteSegment,
    addAllDayHabit,
    removeAllDayHabit,
    addWishlistHabit,
    removeWishlistHabit,
    saveSegmentTemplate,
    saveDayTemplate,
    applySegmentTemplate,
    applyDayTemplate,
    deleteSegmentTemplate,
    deleteDayTemplate,
  } = useHabits(selectedDateId);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [editingSegment, setEditingSegment] = useState<TimeSegment | null>(null);
  const [dayTemplateName, setDayTemplateName] = useState('');
  const [templatesExpanded, setTemplatesExpanded] = useState(false);

  useEffect(() => {
    if (segmentTemplates.length > 0 || dayTemplates.length > 0) {
      setTemplatesExpanded(true);
    }
  }, [segmentTemplates.length, dayTemplates.length]);

  const savedHabits = useMemo(() => {
    const map = new Map<string, HabitDefinition>();
    const addHabit = (habit: HabitDefinition | null) => {
      if (!habit?.name.trim()) return;
      const key = habit.name.trim().toLowerCase();
      if (!map.has(key)) map.set(key, habit);
    };

    allDayHabits.forEach(addHabit);
    segments.forEach((segment) => segment.habits.forEach(addHabit));
    segmentTemplates.forEach((template) => template.habits.forEach(addHabit));
    dayTemplates.forEach((template) => {
      template.allDayHabits?.forEach(addHabit);
      template.segments.forEach((segment) => segment.habits.forEach(addHabit));
    });
    wishlistHabits.forEach((name) => addHabit(wishlistHabitDefinition(name)));

    return Array.from(map.values());
  }, [allDayHabits, dayTemplates, segmentTemplates, segments, wishlistHabits]);

  async function handleCreateSegment(segment: NewTimeSegment) {
    await createSegment(segment);
    toast.success('Segment added');
  }

  async function handleUpdateSegment(id: string, updates: Partial<TimeSegment>) {
    await updateSegment(id, updates);
    toast.success('Segment updated');
  }

  async function handleDeleteSegment(id: string) {
    const segment = segments.find((item) => item.id === id);
    if (!confirm(`Delete the segment "${segment?.name ?? 'this segment'}"?`)) {
      return;
    }
    await deleteSegment(id);
    toast.success('Segment deleted');
  }

  async function handleCreateSegmentTemplate(segment: NewTimeSegment) {
    await saveSegmentTemplate(segment);
    toast.success('Segment template saved');
  }

  async function handleAddAllDayHabit(habit: HabitDefinition) {
    await addAllDayHabit(habit);
    toast.success('All-day habit added');
  }

  async function handleRemoveAllDayHabit(id: string) {
    await removeAllDayHabit(id);
    toast.success('All-day habit removed');
  }

  async function handleSaveDayTemplate(event: React.FormEvent) {
    event.preventDefault();
    try {
      await saveDayTemplate(dayTemplateName);
      setDayTemplateName('');
      toast.success('Day template saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save day template');
    }
  }

  async function handleApplySegmentTemplate(template: SegmentTemplate) {
    try {
      await applySegmentTemplate(template);
      toast.success(`Added ${template.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not apply segment template');
    }
  }

  async function handleApplyDayTemplate(template: DayTemplate) {
    if (segments.length > 0 && !confirm('Replace this day with the selected day template?')) {
      return;
    }
    try {
      await applyDayTemplate(template);
      toast.success(`Applied ${template.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not apply day template');
    }
  }

  async function handleDeleteSegmentTemplate(id: string) {
    try {
      const template = segmentTemplates.find((item) => item.id === id);
      if (!confirm(`Delete the segment template "${template?.name ?? 'this template'}"?`)) {
        return;
      }
      await deleteSegmentTemplate(id);
      toast.success('Segment template deleted');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete segment template');
    }
  }

  async function handleDeleteDayTemplate(id: string) {
    try {
      const template = dayTemplates.find((item) => item.id === id);
      if (!confirm(`Delete the day template "${template?.name ?? 'this template'}"?`)) {
        return;
      }
      await deleteDayTemplate(id);
      toast.success('Day template deleted');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete day template');
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background lumina-mesh-bg">
      <Navbar />

      <main className="relative flex-1 py-5 sm:py-8">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-3 sm:gap-6 sm:px-4 md:px-6">
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"
          >
            <div className="min-w-0">
              <div className="mb-3 flex items-center gap-2">
                <div className="h-px w-5 rounded-full bg-primary/40" />
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">
                  Habit Blocks
                </p>
              </div>
              <h1 className="font-serif text-[2.2rem] font-bold italic leading-none tracking-tight text-foreground sm:text-5xl">
                Habits
              </h1>
              <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                Shape today or tomorrow into reusable blocks and full-day routines.
              </p>
              <div className="mt-3 h-1 w-12 rounded-full bg-gradient-to-r from-primary to-primary/25" />
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-2xl border border-border bg-card/60 p-1.5 shadow-sm backdrop-blur-xl sm:w-[260px]">
              {[
                { label: 'Today', offset: 0 },
                { label: 'Tomorrow', offset: 1 },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => setDayOffset(item.offset)}
                  className={`h-11 rounded-xl text-xs font-bold transition-all ${
                    dayOffset === item.offset
                      ? 'bg-primary text-primary-foreground shadow-md shadow-primary/20'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </motion.div>

          <section className="rounded-2xl border border-border bg-card/55 p-4 shadow-sm backdrop-blur-xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <CalendarDays className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary/80">
                  Planning {dayOffset === 0 ? 'Today' : 'Tomorrow'}
                </p>
                <h2 className="truncate text-lg font-bold text-foreground">
                  {format(selectedDate, 'EEEE, MMM d')}
                </h2>
              </div>
            </div>
          </section>

          <HabitsTimeline
            segments={segments}
            allDayHabits={allDayHabits}
            loading={loading}
            dateLabel={dayOffset === 0 ? 'today' : 'tomorrow'}
            onAdd={() => {
              setEditingSegment(null);
              setIsModalOpen(true);
            }}
            onEdit={(segment) => {
              setEditingSegment(segment);
              setIsModalOpen(true);
            }}
            onDelete={handleDeleteSegment}
          />

          {error && (
            <div className="rounded-2xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-500">
              {error}
            </div>
          )}

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.1 }}
            className="flex flex-col gap-4"
          >
            <HabitCreator
              onAddWishlist={async (habit) => {
                await addWishlistHabit(habit);
                toast.success('Wishlist habit added');
              }}
              onAddAllDay={handleAddAllDayHabit}
            />

            <WishlistHabits
              habits={wishlistHabits}
              onRemove={removeWishlistHabit}
            />

            <AllDayHabits
              habits={allDayHabits}
              onRemove={handleRemoveAllDayHabit}
            />

            <section className="overflow-hidden rounded-2xl border border-border bg-card/45 backdrop-blur-xl">
              <button
                type="button"
                onClick={() => setTemplatesExpanded((current) => !current)}
                className="flex w-full items-center justify-between gap-3 border-b border-border/40 px-4 py-3 text-left"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
                    Templates
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    Save blocks or apply a complete day
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary">
                    {segmentTemplates.length + dayTemplates.length}
                  </span>
                  <motion.div animate={{ rotate: templatesExpanded ? 180 : 0 }} transition={{ duration: 0.18 }}>
                    <ChevronDown className="h-4 w-4 text-muted-foreground" />
                  </motion.div>
                </div>
              </button>

              <AnimatePresence initial={false}>
                {templatesExpanded && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden"
                  >
                    <div className="grid gap-4 px-4 py-4 md:grid-cols-2">
                      <div className="flex flex-col gap-3">
                        <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                          <LayoutTemplate className="h-4 w-4 text-primary" />
                          Segment Templates
                        </div>
                        {templatesLoading ? (
                          <div className="h-20 animate-pulse rounded-xl border border-border/50 bg-muted/45" />
                        ) : segmentTemplates.length === 0 ? (
                          <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                            No segment templates yet.
                          </p>
                        ) : (
                          <div className="flex flex-col gap-2">
                            {segmentTemplates.map((template) => (
                              <div key={template.id} className="rounded-xl border border-border/60 bg-background/45 p-3">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <h3 className="truncate text-sm font-bold text-foreground">{template.name}</h3>
                                    <p className="mt-0.5 text-[11px] font-semibold text-muted-foreground">
                                      {formatTemplateTime(template)} - {template.habits.length} habits
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteSegmentTemplate(template.id)}
                                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-500"
                                    aria-label="Delete segment template"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleApplySegmentTemplate(template)}
                                  className="mt-3 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-primary/10 text-xs font-bold text-primary transition-colors hover:bg-primary/15"
                                >
                                  <CopyPlus className="h-3.5 w-3.5" />
                                  Add to {dayOffset === 0 ? 'Today' : 'Tomorrow'}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col gap-3">
                        <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                          <CalendarDays className="h-4 w-4 text-primary" />
                          Day Templates
                        </div>
                        <form onSubmit={handleSaveDayTemplate} className="flex gap-2">
                          <input
                            type="text"
                            value={dayTemplateName}
                            onChange={(event) => setDayTemplateName(event.target.value)}
                            placeholder="School day, deep work day..."
                            className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-muted/50 px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
                          />
                          <button
                            type="submit"
                            disabled={!dayTemplateName.trim()}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md shadow-primary/20 transition-colors hover:bg-primary/95 disabled:opacity-45"
                            aria-label="Save day template"
                          >
                            <Save className="h-4 w-4" />
                          </button>
                        </form>

                        {templatesLoading ? (
                          <div className="h-20 animate-pulse rounded-xl border border-border/50 bg-muted/45" />
                        ) : dayTemplates.length === 0 ? (
                          <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                            Save the current plan as a day template when it is ready.
                          </p>
                        ) : (
                          <div className="flex flex-col gap-2">
                            {dayTemplates.map((template) => (
                              <div key={template.id} className="rounded-xl border border-border/60 bg-background/45 p-3">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <h3 className="truncate text-sm font-bold text-foreground">{template.name}</h3>
                                    <p className="mt-0.5 text-[11px] font-semibold text-muted-foreground">
                                      {template.segments.length} segments - {template.wishlistHabits?.length ?? 0} wishlist
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteDayTemplate(template.id)}
                                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-500"
                                    aria-label="Delete day template"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleApplyDayTemplate(template)}
                                  className="mt-3 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-primary/10 text-xs font-bold text-primary transition-colors hover:bg-primary/15"
                                >
                                  <CopyPlus className="h-3.5 w-3.5" />
                                  Apply to {dayOffset === 0 ? 'Today' : 'Tomorrow'}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </section>
          </motion.div>
        </div>
      </main>

      <SegmentModal
        isOpen={isModalOpen}
        segment={editingSegment}
        onSave={handleCreateSegment}
        onUpdate={handleUpdateSegment}
        onDelete={handleDeleteSegment}
        availableHabits={savedHabits}
        onClose={() => {
          setIsModalOpen(false);
          setEditingSegment(null);
        }}
      />

      <SegmentModal
        isOpen={isTemplateModalOpen}
        segment={null}
        onSave={handleCreateSegmentTemplate}
        availableHabits={savedHabits}
        onClose={() => setIsTemplateModalOpen(false)}
        title="New Segment Template"
        description="Save a reusable block with its default habits."
        createLabel="Save Template"
      />

    </div>
  );
}
