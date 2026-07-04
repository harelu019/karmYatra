import { useState } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { Navbar } from '@/components/Navbar';
import { HabitsTimeline } from '@/components/HabitsTimeline';
import { SegmentModal } from '@/components/SegmentModal';
import { WishlistHabits } from '@/components/WishlistHabits';
import { useHabits } from '@/hooks/useHabits';
import type { NewTimeSegment, TimeSegment } from '@/types/habits';

export default function Habits() {
  const {
    segments,
    wishlistHabits,
    loading,
    error,
    createSegment,
    updateSegment,
    deleteSegment,
    addWishlistHabit,
    removeWishlistHabit,
  } = useHabits();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSegment, setEditingSegment] = useState<TimeSegment | null>(null);

  async function handleCreateSegment(segment: NewTimeSegment) {
    await createSegment(segment);
    toast.success('Segment added');
  }

  async function handleUpdateSegment(id: string, updates: Partial<TimeSegment>) {
    await updateSegment(id, updates);
    toast.success('Segment updated');
  }

  async function handleDeleteSegment(id: string) {
    await deleteSegment(id);
    toast.success('Segment deleted');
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
            className="flex items-end justify-between gap-4"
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
                Shape your day into named blocks and keep each block's habits visible.
              </p>
              <div className="mt-3 h-1 w-12 rounded-full bg-gradient-to-r from-primary to-primary/25" />
            </div>
          </motion.div>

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
            <WishlistHabits
              habits={wishlistHabits}
              onAdd={addWishlistHabit}
              onRemove={removeWishlistHabit}
            />
            <HabitsTimeline
              segments={segments}
              loading={loading}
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
          </motion.div>
        </div>
      </main>

      <SegmentModal
        isOpen={isModalOpen}
        segment={editingSegment}
        onSave={handleCreateSegment}
        onUpdate={handleUpdateSegment}
        onDelete={handleDeleteSegment}
        onClose={() => {
          setIsModalOpen(false);
          setEditingSegment(null);
        }}
      />
    </div>
  );
}
