import { isTypingTarget, shortcutBinding, shortcutMatches } from '@/hooks/useKeyboardShortcuts';
import { useSettings } from '@/context/SettingsContext';
import React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X, Sparkles } from "lucide-react";
import { SmartCaptureInput } from "./SmartCaptureInput";
import { useTasks } from "../../hooks/useTasks";
import { toast } from "@/lib/toast";
import { NewSegmentTask, type SegmentTask } from "../../types/tasks";

interface GlobalQuickAddModalProps {
  isOpen: boolean;
  onCreated?: (task: SegmentTask) => void;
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
  onCreated,
}: GlobalQuickAddModalProps) {
  const { addTask } = useTasks();
  const { settings } = useSettings();

  const handleAddTask = async (task: NewSegmentTask) => {
    try {
      const created = await addTask(task);
      if (created) onCreated?.(created);
      toast.success("Task created");
    } catch (e: any) {
      toast.error(e?.message || "Failed to create task");
      throw e;
    }
  };

  return (
    <Dialog.Root open={isOpen} onOpenChange={open => { if (!open) onClose(); }}><Dialog.Portal>
      <Dialog.Overlay className="capture-dialog-shade fixed inset-0 z-[10030] bg-black/65" />
      <Dialog.Content onKeyDown={event => {
        if (event.defaultPrevented || event.repeat || isTypingTarget(event.target) || !settings.enableShortcuts) return;
        if ((event.target as HTMLElement).closest('[role="dialog"]') !== event.currentTarget) return;
        if (shortcutMatches(event.nativeEvent, shortcutBinding(settings.keyboardBindings, 'quickAdd'))) { event.preventDefault(); onClose(); }
      }} aria-describedby="quick-task-description" className="capture-dialog-sheet app-popup-surface fixed left-1/2 top-1/2 z-[10031] max-h-[90dvh] w-[min(94vw,1024px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-3xl border border-border/70 bg-card p-5 text-foreground shadow-2xl sm:p-6 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border/50">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-primary/10 text-primary">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <Dialog.Title id="quick-task-title" className="text-base font-bold text-foreground">
                Quick Task Capture
              </Dialog.Title>
              <Dialog.Description id="quick-task-description" className="text-xs text-muted-foreground">
                Capture tasks with natural typed grammar (@today @14:30 ~45m #work !1)
              </Dialog.Description>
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
            captureScope="quick-add"
            autoFocus
            initialValue={initialText}
            defaultDateId={defaultDateId}
            defaultSegmentId={defaultSegmentId}
            defaultScheduledTime={defaultScheduledTime}
            onAddTask={handleAddTask}
            onClose={onClose}
            closeOnSuccess={false}
          />
          <div className="text-[11px] text-muted-foreground/80 leading-relaxed px-1">
            Tip: Type{" "}
            <code className="text-primary font-mono bg-muted/60 px-1 py-0.5 rounded">
              Prepare slides //check metrics// @today @14:30 ~1h #work !1
            </code>{" "}
            or edit the seeded tokens directly. Press <kbd className="font-mono bg-muted px-1 rounded">Enter</kbd> to save.
          </div>
        </div>
      </Dialog.Content>
    </Dialog.Portal></Dialog.Root>
  );
}
