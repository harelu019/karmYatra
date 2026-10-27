import * as React from 'react';
import { useState, useMemo } from 'react';
import { format } from 'date-fns';
import { Reorder, AnimatePresence, motion } from 'framer-motion';
import { toast } from 'sonner';
import {
  Sun,
  MoonStar,
  CheckCircle2,
  Clock,
  Play,
  Plus,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Timer,
  Coffee,
} from 'lucide-react';
import { useTasks } from '@/hooks/useTasks';
import { useCategories } from '@/hooks/useCategories';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useDayCycle } from '@/hooks/useDayCycle';
import { SegmentTask } from '@/types/tasks';
import { YesterdayReflectionBanner } from '@/components/today/YesterdayReflectionBanner';
import { SubjectFilterBar } from '@/components/today/SubjectFilterBar';
import { TodayTaskItem } from '@/components/today/TodayTaskItem';
import { TaskInspectorDrawer } from '@/components/today/TaskInspectorDrawer';
import { ForgottenDayBanner } from '@/components/day/ForgottenDayBanner';
import { StartDayModal } from '@/components/day/StartDayModal';
import { EndDayModal } from '@/components/day/EndDayModal';
import { SmartCaptureInput } from '@/components/capture/SmartCaptureInput';
import { parseSmartCapture } from '@/utils/captureParser';
import { useLocation } from 'wouter';

function formatMinutesToHours(mins: number): string {
  if (mins <= 0) return '0m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `~${h}h ${m}m`;
  if (h > 0) return `~${h}h`;
  return `~${m}m`;
}

export default function HomePage() {
  const [, setLocation] = useLocation();
  const { todayId, currentDayState } = useDayCycle();
  const { todayTasks, toggleTaskStatus, reorderTasks, addTask } = useTasks();
  const { categories } = useCategories();
  const { sessions } = useFocusSessions();

  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [inspectingTask, setInspectingTask] = useState<SegmentTask | null>(null);
  const [showCompleted, setShowCompleted] = useState<boolean>(true);
  const [startDayModalOpen, setStartDayModalOpen] = useState(false);
  const [endDayModalOpen, setEndDayModalOpen] = useState(false);

  // Split tasks into active vs completed
  const activeTasks = useMemo(() => {
    return todayTasks.filter((t) => t.status === 'pending');
  }, [todayTasks]);

  const completedTasks = useMemo(() => {
    return todayTasks.filter((t) => t.status === 'finished');
  }, [todayTasks]);

  // Filter active tasks by category if selected
  const filteredActiveTasks = useMemo(() => {
    if (!selectedCategoryId) return activeTasks;
    return activeTasks.filter((t) => t.categoryId === selectedCategoryId);
  }, [activeTasks, selectedCategoryId]);

  // Stats calculation
  const totalEstimateRemaining = useMemo(() => {
    return activeTasks.reduce((acc, t) => acc + (t.estimatedMinutes || 25), 0);
  }, [activeTasks]);

  const todaySessions = useMemo(() => {
    return sessions.filter(
      (s) => s.attributedDayId === todayId || s.startedAt.startsWith(todayId)
    );
  }, [sessions, todayId]);

  const totalWorkingTodayMinutes = useMemo(() => {
    const totalSecs = todaySessions.reduce((acc, s) => acc + s.durationSeconds, 0);
    return Math.round(totalSecs / 60);
  }, [todaySessions]);

  const handleReorder = async (newOrder: SegmentTask[]) => {
    // Call optimistic batch reorder in useTasks
    await reorderTasks(newOrder);
  };

  const handleStartFocus = (task: SegmentTask) => {
    setLocation(`/focus?taskId=${task.id}`);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Forgotten Day Banner if night boundary passed without closing */}
      <ForgottenDayBanner onOpenEndDay={() => setEndDayModalOpen(true)} />

      {/* ── 1. Top Section: Yesterday's Reflection & Intentions (Collapsible with memory) ── */}
      <YesterdayReflectionBanner />

      {/* ── 2. Time & Day Metrics Bar (Super Productivity Style) ── */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 rounded-2xl bg-card/60 border border-border/60 backdrop-blur-xl shadow-xs">
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-foreground">
            {format(new Date(), 'EEEE, MMMM d')}
          </span>
          <span className="text-xs text-muted-foreground">•</span>
          <span className="text-xs font-semibold text-muted-foreground">
            {activeTasks.length} active {activeTasks.length === 1 ? 'task' : 'tasks'}
          </span>
        </div>

        <div className="flex items-center gap-4 sm:gap-6 text-xs text-muted-foreground flex-wrap">
          <div className="flex items-center gap-1.5 font-medium">
            <Clock className="w-3.5 h-3.5 text-primary" />
            <span>Estimate remaining:</span>
            <span className="font-mono font-bold text-foreground">
              {formatMinutesToHours(totalEstimateRemaining)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 font-medium">
            <Timer className="w-3.5 h-3.5 text-emerald-500" />
            <span>Working today:</span>
            <span className="font-mono font-bold text-foreground">
              {formatMinutesToHours(totalWorkingTodayMinutes)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 font-medium">
            <CheckCircle2 className="w-3.5 h-3.5 text-indigo-500" />
            <span>Completed:</span>
            <span className="font-mono font-bold text-foreground">
              {completedTasks.length}/{todayTasks.length}
            </span>
          </div>
        </div>
      </div>

      {/* ── 3. Subject / Category Filter Bar ── */}
      <SubjectFilterBar
        tasks={activeTasks}
        selectedCategoryId={selectedCategoryId}
        onSelectCategory={setSelectedCategoryId}
      />

      {/* ── 4. Inline Quick Capture Field (Super Productivity "Enter a title") ── */}
      <div className="relative">
        <SmartCaptureInput
          placeholder="Enter a title or smart capture (@today ~45m #physics !1)..."
          defaultDateId={todayId}
          defaultCategoryId={selectedCategoryId || undefined}
          onAddTask={addTask}
          autoFocus={false}
          className="bg-card/70 border-border/70 shadow-xs"
        />
      </div>

      {/* ── 5. Active Task List (Drag & Drop Reorderable with Framer Motion) ── */}
      <div className="space-y-2">
        {filteredActiveTasks.length === 0 ? (
          <div className="py-12 text-center rounded-2xl border border-dashed border-border/60 bg-muted/10">
            <p className="text-sm font-semibold text-foreground">All clear for now</p>
            <p className="text-xs text-muted-foreground mt-1">
              {selectedCategoryId
                ? 'No pending tasks for this category.'
                : 'No pending tasks for today. Add one above or pull from your Inbox!'}
            </p>
          </div>
        ) : (
          <Reorder.Group
            axis="y"
            values={filteredActiveTasks}
            onReorder={handleReorder}
            className="space-y-2"
          >
            {filteredActiveTasks.map((task) => {
              const category = categories.find((c) => c.id === task.categoryId);
              return (
                <TodayTaskItem
                  key={task.id}
                  task={task}
                  category={category}
                  onToggleStatus={toggleTaskStatus}
                  onStartFocus={handleStartFocus}
                  onInspect={setInspectingTask}
                />
              );
            })}
          </Reorder.Group>
        )}
      </div>

      {/* ── 6. Completed Tasks Accordion ── */}
      {completedTasks.length > 0 && (
        <div className="pt-4 border-t border-border/50">
          <button
            type="button"
            onClick={() => setShowCompleted((prev) => !prev)}
            className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors mb-3 select-none"
          >
            {showCompleted ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            <span>Completed Tasks ({completedTasks.length})</span>
          </button>

          <AnimatePresence initial={false}>
            {showCompleted && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="space-y-2 overflow-hidden"
              >
                {completedTasks.map((task) => {
                  const category = categories.find((c) => c.id === task.categoryId);
                  return (
                    <TodayTaskItem
                      key={task.id}
                      task={task}
                      category={category}
                      onToggleStatus={toggleTaskStatus}
                      onStartFocus={handleStartFocus}
                      onInspect={setInspectingTask}
                      isDraggable={false}
                    />
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* ── 7. Finish Day Anchor Button ── */}
      <div className="pt-8 pb-4 flex justify-center">
        <button
          type="button"
          onClick={() => setEndDayModalOpen(true)}
          className="group flex items-center gap-2 px-6 py-3 rounded-2xl bg-primary text-primary-foreground font-bold text-sm shadow-lg shadow-primary/25 hover:shadow-xl hover:shadow-primary/30 hover:scale-[1.02] active:scale-[0.98] transition-all"
        >
          <MoonStar className="w-4 h-4 group-hover:-rotate-12 transition-transform" />
          <span>Finish Day & Evening Review</span>
        </button>
      </div>

      {/* ── Modals & Drawers ── */}
      <TaskInspectorDrawer
        task={inspectingTask}
        isOpen={Boolean(inspectingTask)}
        onClose={() => setInspectingTask(null)}
      />

      <StartDayModal
        isOpen={startDayModalOpen}
        onClose={() => setStartDayModalOpen(false)}
      />

      <EndDayModal
        isOpen={endDayModalOpen}
        onClose={() => setEndDayModalOpen(false)}
      />
    </div>
  );
}
