// ── Karmyatra Skeleton Components ──────────────────────────────────────
// Shimmer placeholders that match the shapes of real cards. Shown while
// fresh Firebase data loads in the background on first-ever visit.

import { motion } from 'framer-motion';

// Base shimmer element
function Shimmer({ className }: { className?: string }) {
  return (
    <div
      className={`
        relative overflow-hidden rounded-lg
        bg-[hsl(var(--muted))]
        ${className ?? ''}
      `}
    >
      <motion.div
        className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-[hsl(var(--background))/40] to-transparent"
        animate={{ translateX: ['−100%', '200%'] }}
        transition={{ duration: 1.4, repeat: Infinity, ease: 'linear', repeatDelay: 0.3 }}
      />
    </div>
  );
}

// ── Reflection card skeleton (matches ReflectionCard) ──────────────
export function ReflectionCardSkeleton() {
  return (
    <div className="rounded-2xl border border-border/60 bg-card p-4 flex flex-col gap-3 min-h-[140px]">
      <Shimmer className="h-4 w-24 rounded-md" />
      <Shimmer className="h-3 w-full rounded-md" />
      <Shimmer className="h-3 w-4/5 rounded-md" />
      <Shimmer className="h-3 w-3/5 rounded-md" />
    </div>
  );
}

// ── History entry row skeleton ─────────────────────────────────────
export function HistoryRowSkeleton({ index = 0 }: { index?: number }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ delay: index * 0.05 }}
      className="rounded-2xl border border-border/60 bg-card overflow-hidden"
    >
      {/* Date strip */}
      <div className="flex items-center px-4 py-3 border-b border-border/40 bg-muted/30">
        <Shimmer className="h-4 w-36 rounded-md" />
      </div>
      {/* Field rows */}
      <div className="flex flex-col sm:flex-row">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex-1 px-4 py-2.5 flex items-start gap-2">
            <Shimmer className="h-3 w-3 rounded-full mt-0.5 flex-shrink-0" />
            <Shimmer className="h-3 w-full rounded-md" />
          </div>
        ))}
      </div>
    </motion.div>
  );
}

// ── Goal card skeleton ─────────────────────────────────────────────
export function GoalCardSkeleton({ index = 0 }: { index?: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, x: -10 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: index * 0.06 }}
      className="rounded-xl border border-l-[3px] border-border/60 border-l-violet-400/40 bg-card p-3 flex items-center gap-3"
    >
      <div className="flex-1 flex flex-col gap-2">
        <Shimmer className="h-3.5 w-3/4 rounded-md" />
        <Shimmer className="h-3 w-1/2 rounded-md" />
      </div>
      <Shimmer className="h-6 w-6 rounded-lg flex-shrink-0" />
    </motion.div>
  );
}

// ── Full home page skeleton (before any cache data) ─────────────────
export function HomePageSkeleton() {
  return (
    <div className="flex flex-col gap-6 w-full">
      {/* Reflection cards row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <ReflectionCardSkeleton />
        <ReflectionCardSkeleton />
        <ReflectionCardSkeleton />
      </div>
      {/* Save button placeholder */}
      <Shimmer className="h-14 w-full rounded-2xl" />
      {/* History header */}
      <div className="flex items-center gap-2.5 pt-3 border-t border-border/50">
        <Shimmer className="h-4 w-4 rounded" />
        <Shimmer className="h-4 w-32 rounded-md" />
      </div>
      {/* History rows */}
      {[0, 1, 2].map((i) => <HistoryRowSkeleton key={i} index={i} />)}
    </div>
  );
}

// ── Goal pyramid skeleton ──────────────────────────────────────────
export function GoalPyramidSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      {/* Tier tabs */}
      <div className="flex gap-2 pb-1 border-b border-border/40">
        {[0, 1, 2, 3].map((i) => (
          <Shimmer key={i} className="h-7 w-16 rounded-lg" />
        ))}
      </div>
      {/* Goal cards */}
      {[0, 1, 2].map((i) => <GoalCardSkeleton key={i} index={i} />)}
    </div>
  );
}
