import { motion } from 'framer-motion';
import { BookOpenCheck, Flame, Loader2 } from 'lucide-react';

interface WeeklyReviewButtonProps {
  streakCount: number;
  onOpen: () => void;
  isLoading?: boolean;
}

export function WeeklyReviewButton({ streakCount, onOpen, isLoading }: WeeklyReviewButtonProps) {
  return (
    <motion.button
      type="button"
      onClick={onOpen}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      whileTap={{ scale: 0.985 }}
      className="w-full rounded-2xl border border-border/60 bg-card/60 p-4 text-left shadow-sm backdrop-blur-xl transition-all hover:border-primary/35 hover:shadow-md"
    >
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <BookOpenCheck className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-foreground">How was your week?</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Capture progress, habits, challenges, and the win worth remembering.
          </p>
        </div>
        <div className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-primary/20 bg-primary/10 px-2.5 text-xs font-bold text-primary">
          {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Flame className="h-3.5 w-3.5" />}
          {streakCount}
        </div>
      </div>
    </motion.button>
  );
}

