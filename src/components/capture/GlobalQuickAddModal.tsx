import React, { useEffect } from "react";
import { X, Sparkles, CheckSquare } from "lucide-react";
import { SmartCaptureInput } from "./SmartCaptureInput";
import { motion, AnimatePresence } from "framer-motion";
import { useTasks } from "../../hooks/useTasks";
import { toast } from "sonner";
import { NewSegmentTask } from "../../types/tasks";

interface GlobalQuickAddModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultDateId?: string;
  defaultSegmentId?: string;
  defaultScheduledTime?: string;
  initialText?: string;
}

export function GlobalQuickAddModal({
  isOpen,
  onClose,
  defaultDateId,
  defaultSegmentId,
  defaultScheduledTime,
  initialText,
}: GlobalQuickAddModalProps) {
  const { addTask } = useTasks();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleAddTask = async (task: NewSegmentTask) => {
    try {
      await addTask(task);
      toast.success("Task created");
      onClose();
    } catch (e: any) {
      toast.error(e?.message || "Failed to create task");
    }
  };

  return (
    <AnimatePresence>
    {isOpen && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-background/55 p-4 pt-[16vh] backdrop-blur-md" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <motion.div role="dialog" aria-modal="true" aria-labelledby="quick-task-title" initial={{ opacity: 0, y: -18, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -12, scale: 0.98 }} transition={{ type: 'spring', stiffness: 360, damping: 30 }} className="relative w-full max-w-5xl rounded-3xl border border-border/70 bg-card p-5 sm:p-6 shadow-2xl space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border/50">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-primary/10 text-primary">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 id="quick-task-title" className="text-base font-bold text-foreground">
                Quick Task Capture
              </h2>
              <p className="text-xs text-muted-foreground">
                Capture tasks with natural typed grammar (@today ~45m #work !1)
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close quick task capture"
            onClick={onClose}
            className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/70 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Task capture content */}
        <div className="space-y-3">
          <SmartCaptureInput
            autoFocus
            initialValue={initialText}
            defaultDateId={defaultDateId}
            defaultSegmentId={defaultSegmentId}
            defaultScheduledTime={defaultScheduledTime}
            onAddTask={handleAddTask}
            onClose={onClose}
          />
          <div className="text-[11px] text-muted-foreground/80 leading-relaxed px-1">
            Tip: Type{" "}
            <code className="text-primary font-mono bg-muted/60 px-1 py-0.5 rounded">
              Prepare presentation @today ~1h #work !1
            </code>{" "}
            or use the symbol buttons. Press <kbd className="font-mono bg-muted px-1 rounded">Enter</kbd> to save.
          </div>
        </div>
      </motion.div>
    </motion.div>}
    </AnimatePresence>
  );
}
