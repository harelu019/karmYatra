import { JournalPrompts } from '@/components/JournalPrompts';
import { journalForEntry, journalRatingScale } from '@/utils/journalMethods';
import * as React from 'react';
import { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { format, subDays, parseISO } from 'date-fns';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Star,
  Plus,
  Sparkles,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react';
import { useReflections, ReflectionEntry } from '@/hooks/useReflections';
import { useTasks } from '@/hooks/useTasks';
import { useActivityDay } from '@/hooks/useActivityDay';
import { toast } from '@/lib/toast';

const STORAGE_COLLAPSED_KEY = 'lumina_yesterday_collapsed';

interface YesterdayReflectionBannerProps {
  onOpenQuickAddWithText?: (text: string) => void;
}

export function YesterdayReflectionBanner({ onOpenQuickAddWithText }: YesterdayReflectionBannerProps) {
  const { reflections, isLoaded } = useReflections();
  const { addTask } = useTasks();
  const { todayId } = useActivityDay();

  // Remember collapsed/expanded state in localStorage. Default is EXPANDED (false) on first login.
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      const stored = localStorage.getItem(STORAGE_COLLAPSED_KEY);
      return stored === 'true'; // false if not set (meaning expanded on first open)
    } catch {
      return false;
    }
  });

  const toggleCollapse = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      try { localStorage.setItem(STORAGE_COLLAPSED_KEY, String(next)); } catch {}
      return next;
    });
  };

  const yesterdayDateId = format(subDays(new Date(`${todayId}T12:00:00`), 1), 'yyyy-MM-dd');
  const yesterdayEntry: ReflectionEntry | undefined = useMemo(() => reflections
    .filter(entry => /^\d{4}-\d{2}-\d{2}$/.test(entry.date) && entry.date < todayId)
    .sort((a, b) => b.date.localeCompare(a.date))[0], [reflections, todayId]);
  const isYesterday = yesterdayEntry?.date === yesterdayDateId;

  const handleAddIntentionAsTask = async () => {
    if (!yesterdayEntry?.improve) return;
    try {
      await addTask({
        title: yesterdayEntry.improve.trim(),
        dateId: todayId,
        segmentId: '',
        segmentName: '',
        priority: 1,
      });
      toast.success('Added the intention to Today’s tasks!');
    } catch {
      toast.error('Failed to add task');
    }
  };

  if (!isLoaded && !yesterdayEntry) return null;

  const formattedDate = yesterdayEntry
    ? (() => {
        try {
          return format(parseISO(yesterdayEntry.date), 'EEEE, MMMM d');
        } catch {
          return yesterdayEntry.date;
        }
      })()
    : format(subDays(new Date(), 1), 'EEEE, MMMM d');

  const rating = yesterdayEntry?.rating || 0;

  return (
    <div className="w-full mb-6">
      <div className="rounded-2xl border border-border/70 app-panel-fill shadow-sm overflow-hidden transition-all">
        {/* Header Ribbon (always visible) */}
        <div
          onClick={toggleCollapse}
          className="flex items-center justify-between px-4 sm:px-6 py-3 cursor-pointer hover:bg-muted/30 transition-colors select-none"
        >
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="w-7 h-7 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {isYesterday ? "Yesterday's Brief" : 'Last Brief'}
              </span>
              <span className="text-xs text-muted-foreground hidden sm:inline">•</span>
              <span className="text-xs font-semibold text-foreground truncate hidden sm:inline">
                {formattedDate}
              </span>
              {rating > 0 && (
                <div className="flex items-center gap-0.5 ml-1">
                  {Array.from({ length: journalRatingScale(yesterdayEntry) }).map((_, i) => (
                    <Star
                      key={i}
                      className={`w-3 h-3 ${
                        i < rating
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-muted-foreground/30'
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isCollapsed && yesterdayEntry?.improve && (
              <span className="text-xs text-muted-foreground truncate max-w-[200px] sm:max-w-xs hidden md:inline italic">
                "{yesterdayEntry.improve}"
              </span>
            )}
            <button
              type="button"
              className="flex items-center gap-1 text-xs font-semibold text-primary/90 hover:text-primary transition-colors"
            >
              <span>{isCollapsed ? 'Expand' : 'Collapse'}</span>
              {isCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Collapsible Content */}
        <AnimatePresence initial={false}>
          {!isCollapsed && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden border-t border-border/50"
            >
              {yesterdayEntry ? (
                <div className="space-y-3 p-4 sm:p-6">
                  <JournalPrompts content={journalForEntry(yesterdayEntry)} />
                  {yesterdayEntry.improve && <button type="button" onClick={handleAddIntentionAsTask}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground">
                    <Plus className="h-3.5 w-3.5" /> Add intention to today’s tasks
                  </button>}
                </div>
              ) : (
                <div className="p-6 text-center text-xs text-muted-foreground">
                  No earlier journal entries yet. Your latest previous brief will appear here.
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
