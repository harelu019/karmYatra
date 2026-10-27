import React from "react";
import { X, Sparkles, CheckSquare } from "lucide-react";
import { SmartCaptureInput } from "./SmartCaptureInput";
import { useTasks } from "../../hooks/useTasks";
import { toast } from "sonner";
import { NewSegmentTask } from "../../types/tasks";

interface GlobalQuickAddModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultDateId?: string;
  defaultSegmentId?: string;
  initialText?: string;
}

export function GlobalQuickAddModal({
  isOpen,
  onClose,
  defaultDateId,
  defaultSegmentId,
  initialText,
}: GlobalQuickAddModalProps) {
  const { addTask } = useTasks();

  if (!isOpen) return null;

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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-xl rounded-3xl border border-border/70 bg-card p-5 sm:p-6 shadow-2xl space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border/50">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-primary/10 text-primary">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">
                Quick Task Capture
              </h2>
              <p className="text-xs text-muted-foreground">
                Capture tasks with natural typed grammar (@today ~45m #physics !1)
              </p>
            </div>
          </div>
          <button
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
            onAddTask={handleAddTask}
            onClose={onClose}
          />
          <div className="text-[11px] text-muted-foreground/80 leading-relaxed px-1">
            Tip: Type{" "}
            <code className="text-primary font-mono bg-muted/60 px-1 py-0.5 rounded">
              Solve PYQs @today ~1h #physics !1
            </code>{" "}
            or use the symbol buttons. Press <kbd className="font-mono bg-muted px-1 rounded">Enter</kbd> to save.
          </div>
        </div>
      </div>
    </div>
  );
}
