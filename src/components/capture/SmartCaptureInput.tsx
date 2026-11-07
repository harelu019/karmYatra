import { useActivityDay } from '@/hooks/useActivityDay';
import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  Calendar,
  Clock,
  Tag,
  FolderGit2,
  AlertCircle,
  Repeat,
  FileText,
  X,
  Sparkles,
  ArrowRight,
  Plus,
  SlidersHorizontal,
  ChevronRight,
  Flag,
  Layers,
} from "lucide-react";
import {
  parseSmartCapture,
  ParsedCaptureResult,
  ParsedCaptureToken,
} from "../../utils/captureParser";
import { useCategories } from "../../hooks/useCategories";
import { useHabits, getTodayId } from "../../hooks/useHabits";
import { TimeSegment } from "../../types/habits";
import { NewSegmentTask, TaskPriority, TaskRecurrence } from "../../types/tasks";
import { getRecurrenceLabel } from "../../utils/taskRecurrence";
import { DurationDialModal } from "../modals/DurationDialModal";
import { RecurrencePickerModal } from "../modals/RecurrencePickerModal";
import { CategoryManagerModal } from "../modals/CategoryManagerModal";
import { SegmentPickerModal } from "../modals/SegmentPickerModal";
import { PriorityPickerModal } from "../modals/PriorityPickerModal";

interface SmartCaptureInputProps {
  placeholder?: string;
  defaultDateId?: string;
  defaultSegmentId?: string;
  defaultSegmentName?: string;
  defaultCategoryId?: string;
  defaultScheduledTime?: string;
  initialValue?: string;
  onAddTask?: (task: NewSegmentTask) => Promise<any>;
  onClose?: () => void;
  autoFocus?: boolean;
  className?: string;
}

export function SmartCaptureInput({
  placeholder = "e.g. Draft proposal @today ~1h30m #work >morning !1",
  defaultDateId,
  defaultSegmentId,
  defaultSegmentName,
  defaultCategoryId,
  defaultScheduledTime,
  initialValue = "",
  onAddTask,
  onClose,
  autoFocus = false,
  className = "",
}: SmartCaptureInputProps) {
  const [rawText, setRawText] = useState(initialValue);
  const [showDetails, setShowDetails] = useState(Boolean(defaultScheduledTime));
  const [fields, setFields] = useState<{
    dateId?: string;
    scheduledTime?: string;
    estimatedMinutes?: number;
    categoryId?: string;
    segmentId?: string;
    segmentName?: string;
    priority?: TaskPriority;
    recurrence?: TaskRecurrence;
    notes?: string;
  }>({
    scheduledTime: defaultScheduledTime,
    segmentId: defaultSegmentId,
    segmentName: defaultSegmentName,
    categoryId: defaultCategoryId,
  });

  // Spotlight Modals state
  const [isDurationModalOpen, setIsDurationModalOpen] = useState(false);
  const [isRecurrenceModalOpen, setIsRecurrenceModalOpen] = useState(false);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [isSegmentModalOpen, setIsSegmentModalOpen] = useState(false);
  const [isPriorityModalOpen, setIsPriorityModalOpen] = useState(false);

  const { todayId: activityTodayId } = useActivityDay();
  const inputRef = useRef<HTMLInputElement>(null);
  const { categories } = useCategories();
  const { segments } = useHabits();
  const availableSegments: TimeSegment[] = segments || [];

  useEffect(() => {
    if (autoFocus && inputRef.current) {
      inputRef.current.focus();
    }
  }, [autoFocus]);

  // Parse on the fly
  const parsed: ParsedCaptureResult = useMemo(() => {
    return parseSmartCapture(rawText, {
      referenceDate: new Date(`${activityTodayId}T12:00:00`),
      availableCategories: categories,
      availableSegments,
    });
  }, [rawText, categories, availableSegments, activityTodayId]);

  const effectiveEstimatedMinutes =
    fields.estimatedMinutes ?? parsed.estimatedMinutes;
  const effectiveRecurrence = fields.recurrence ?? parsed.recurrence;
  const effectiveCategoryId =
    fields.categoryId ?? parsed.categoryId ?? defaultCategoryId;
  const effectiveCategory = categories.find((c) => c.id === effectiveCategoryId);
  const effectivePriority = fields.priority ?? parsed.priority;
  const effectiveSegmentId =
    fields.segmentId ?? parsed.segmentId ?? defaultSegmentId;
  const effectiveSegment = availableSegments.find((s) => s.id === effectiveSegmentId);

  const insertSymbol = (sym: string) => {
    // Also trigger modal immediately if relevant
    if (sym === "~") setIsDurationModalOpen(true);
    else if (sym === "^") setIsRecurrenceModalOpen(true);
    else if (sym === "#") setIsCategoryModalOpen(true);
    else if (sym === ">") setIsSegmentModalOpen(true);
    else if (sym === "!") setIsPriorityModalOpen(true);
    else {
      setRawText((prev) => {
        const spacer = prev.length > 0 && !prev.endsWith(" ") ? " " : "";
        return `${prev}${spacer}${sym}`;
      });
      if (inputRef.current) {
        inputRef.current.focus();
      }
    }
  };

  const [savingTask, setSavingTask] = React.useState(false);
  const [saveError, setSaveError] = React.useState('');
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalTitle = parsed.title || rawText.trim();
    if (!finalTitle || !onAddTask || savingTask) return;

    let finalSegmentId = fields.segmentId || parsed.segmentId || defaultSegmentId || "";
    let finalSegmentName = fields.segmentName || parsed.segmentName || defaultSegmentName || "";

    if (finalSegmentId && !finalSegmentName) {
      const match = availableSegments.find((s) => s.id === finalSegmentId);
      if (match) finalSegmentName = match.name;
    }

    const newTask: NewSegmentTask = {
      title: finalTitle,
      dateId: fields.dateId ?? parsed.dateId ?? defaultDateId ?? activityTodayId,
      scheduledTime: fields.scheduledTime ?? defaultScheduledTime,
      estimatedMinutes: fields.estimatedMinutes ?? parsed.estimatedMinutes,
      segmentId: finalSegmentId,
      segmentName: finalSegmentName,
      categoryId: fields.categoryId ?? effectiveCategoryId,
      priority: fields.priority ?? parsed.priority,
      notes: fields.notes ?? parsed.notes,
      recurrence: fields.recurrence ?? parsed.recurrence,
    };

    setSavingTask(true); setSaveError('');
    try {
      await onAddTask(newTask);
      setRawText("");
      setFields({});
      if (onClose) onClose();
    } catch (error) { setSaveError(error instanceof Error ? error.message : 'Could not save the task. Please try again.'); }
    finally { setSavingTask(false); }
  };

  const priorityLabel =
    effectivePriority === 1
      ? "P1 · High"
      : effectivePriority === 2
      ? "P2 · Medium"
      : effectivePriority === 3
      ? "P3 · Low"
      : "No Priority";

  return (
    <>
      {saveError && <p role="alert" className="mb-2 text-xs text-destructive">{saveError}</p>}
      <div
        className={`rounded-2xl border border-border/70 bg-card/90 surface-tint p-3 shadow-xl transition-all ${className}`}
      >
        <form onSubmit={handleSave} className="space-y-2.5">
          <div className="relative flex items-center">
            <input
              ref={inputRef}
              type="text"
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={placeholder}
              className="w-full rounded-xl bg-background/50 border border-border/50 px-3.5 py-2.5 text-sm font-medium text-foreground placeholder:text-muted-foreground/60 focus:border-primary/70 focus:outline-none focus:ring-2 focus:ring-primary/20 transition pr-10"
            />
            {rawText.trim().length > 0 && (
              <button
                type="submit"
                disabled={savingTask}
                className="absolute right-2 p-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition shadow-sm"
                title="Add task (Enter)"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Feature-Full Attribute Grid */}
          {showDetails && (
            <div className="grid gap-2 rounded-2xl border border-border/60 bg-background/45 p-3 sm:grid-cols-2 lg:grid-cols-4 animate-in fade-in">
              {/* Day input */}
              <label className="space-y-1 text-[11px] font-semibold text-muted-foreground">
                Scheduled Day
                <input
                  type="date"
                  value={
                    fields.dateId ??
                    parsed.dateId ??
                    defaultDateId ??
                    activityTodayId
                  }
                  onChange={(e) =>
                    setFields((f) => ({
                      ...f,
                      dateId: e.target.value || activityTodayId,
                    }))
                  }
                  className="h-9 w-full rounded-xl border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
                />
              </label>

              {/* Start time */}
              <label className="space-y-1 text-[11px] font-semibold text-muted-foreground">
                Start Time
                <input
                  type="time"
                  value={fields.scheduledTime ?? defaultScheduledTime ?? ""}
                  onChange={(e) =>
                    setFields((f) => ({ ...f, scheduledTime: e.target.value }))
                  }
                  className="h-9 w-full rounded-xl border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:border-primary"
                />
              </label>

              {/* Estimated Duration Dial Trigger */}
              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-muted-foreground block">
                  Estimated Duration
                </span>
                <button
                  type="button"
                  onClick={() => setIsDurationModalOpen(true)}
                  className={`w-full h-9 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between transition ${
                    effectiveEstimatedMinutes
                      ? "border-amber-500/50 bg-amber-500/10 text-amber-400 font-bold"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    <Clock className="w-3.5 h-3.5 text-amber-500" />
                    <span>
                      {effectiveEstimatedMinutes
                        ? `${effectiveEstimatedMinutes}m (~${(
                            effectiveEstimatedMinutes / 25
                          ).toFixed(1)} Pomo)`
                        : "Set duration..."}
                    </span>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60" />
                </button>
              </div>

              {/* Recurrence Rule Trigger */}
              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-muted-foreground block">
                  Recurrence
                </span>
                <button
                  type="button"
                  onClick={() => setIsRecurrenceModalOpen(true)}
                  className={`w-full h-9 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between transition truncate ${
                    effectiveRecurrence
                      ? "border-purple-500/50 bg-purple-500/10 text-purple-400 font-bold"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    <Repeat className="w-3.5 h-3.5 text-purple-500 shrink-0" />
                    <span className="truncate">
                      {getRecurrenceLabel(effectiveRecurrence)}
                    </span>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
                </button>
              </div>

              {/* Category Manager Trigger */}
              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-muted-foreground block">
                  Category
                </span>
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(true)}
                  className={`w-full h-9 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between transition ${
                    effectiveCategory
                      ? "border-purple-500/50 bg-purple-500/10 text-foreground font-bold"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    {effectiveCategory ? (
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: effectiveCategory.color }}
                      />
                    ) : (
                      <Tag className="w-3.5 h-3.5 text-muted-foreground" />
                    )}
                    <span className="truncate">
                      {effectiveCategory ? effectiveCategory.name : "Select category..."}
                    </span>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60" />
                </button>
              </div>

              {/* Priority Picker Trigger */}
              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-muted-foreground block">
                  Priority
                </span>
                <button
                  type="button"
                  onClick={() => setIsPriorityModalOpen(true)}
                  className={`w-full h-9 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between transition ${
                    effectivePriority
                      ? effectivePriority === 1
                        ? "border-rose-500/50 bg-rose-500/10 text-rose-400 font-bold"
                        : effectivePriority === 2
                        ? "border-amber-500/50 bg-amber-500/10 text-amber-400 font-bold"
                        : "border-sky-500/50 bg-sky-500/10 text-sky-400 font-bold"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    <Flag className="w-3.5 h-3.5" />
                    <span>{priorityLabel}</span>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60" />
                </button>
              </div>

              {/* Segment Picker Trigger */}
              <div className="space-y-1 sm:col-span-2">
                <span className="text-[11px] font-semibold text-muted-foreground block">
                  Time Segment
                </span>
                <button
                  type="button"
                  onClick={() => setIsSegmentModalOpen(true)}
                  className={`w-full h-9 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between transition ${
                    effectiveSegment
                      ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-400 font-bold"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    <Layers className="w-3.5 h-3.5 text-emerald-500" />
                    <span className="truncate">
                      {effectiveSegment
                        ? `${effectiveSegment.name} (${effectiveSegment.startTime} - ${effectiveSegment.endTime})`
                        : "No segment attached"}
                    </span>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60" />
                </button>
              </div>

              {/* Note input */}
              <label className="space-y-1 text-[11px] font-semibold text-muted-foreground sm:col-span-2 lg:col-span-4">
                Task Note
                <textarea
                  rows={2}
                  value={fields.notes ?? parsed.notes ?? ""}
                  onChange={(e) =>
                    setFields((f) => ({ ...f, notes: e.target.value }))
                  }
                  placeholder="Context, formulas, or links for future you…"
                  className="w-full resize-y rounded-xl border border-border bg-card p-2 text-xs text-foreground focus:outline-none focus:border-primary"
                />
              </label>
            </div>
          )}

          {/* Quick Symbol Toolbar for Touch/Mobile & Desktop */}
          <div className="flex flex-wrap items-center gap-1.5 pb-1 text-xs text-muted-foreground">
            <span className="text-[10px] uppercase font-semibold text-muted-foreground/60 mr-1 select-none">
              Options:
            </span>
            <button
              type="button"
              onClick={() => insertSymbol("@")}
              className="px-2 py-1 rounded-lg bg-muted/60 hover:bg-muted font-mono hover:text-foreground transition flex items-center gap-1 text-[11px]"
              title="Date (@today, @tmrw, @mon)"
            >
              <Calendar className="w-3 h-3 text-sky-400" /> @date
            </button>
            <button
              type="button"
              onClick={() => insertSymbol("~")}
              className="px-2 py-1 rounded-lg bg-muted/60 hover:bg-muted font-mono hover:text-foreground transition flex items-center gap-1 text-[11px]"
              title="Duration Dial (~45m, ~1h30m)"
            >
              <Clock className="w-3 h-3 text-amber-400" /> ~time dial
            </button>
            <button
              type="button"
              onClick={() => insertSymbol("#")}
              className="px-2 py-1 rounded-lg bg-muted/60 hover:bg-muted font-mono hover:text-foreground transition flex items-center gap-1 text-[11px]"
              title="Manage Categories (#work, #study)"
            >
              <Tag className="w-3 h-3 text-purple-400" /> #category
            </button>
            <button
              type="button"
              onClick={() => insertSymbol(">")}
              className="px-2 py-1 rounded-lg bg-muted/60 hover:bg-muted font-mono hover:text-foreground transition flex items-center gap-1 text-[11px]"
              title="Segment (>morning, >focus)"
            >
              <FolderGit2 className="w-3 h-3 text-emerald-400" /> &gt;segment
            </button>
            <button
              type="button"
              onClick={() => insertSymbol("!")}
              className="px-2 py-1 rounded-lg bg-muted/60 hover:bg-muted font-mono hover:text-foreground transition flex items-center gap-1 text-[11px]"
              title="Priority (!1 high, !2 med, !3 low)"
            >
              <AlertCircle className="w-3 h-3 text-rose-400" /> !priority
            </button>
            <button
              type="button"
              onClick={() => insertSymbol("^")}
              className="px-2 py-1 rounded-lg bg-muted/60 hover:bg-muted font-mono hover:text-foreground transition flex items-center gap-1 text-[11px]"
              title="Recurrence Modal (^daily, ^weekdays)"
            >
              <Repeat className="w-3 h-3 text-purple-400" /> ^repeat
            </button>
            <button
              type="button"
              onClick={() => insertSymbol("//")}
              className="px-2 py-1 rounded-lg bg-muted/60 hover:bg-muted font-mono hover:text-foreground transition flex items-center gap-1 text-[11px]"
              title="Note (//context)"
            >
              <FileText className="w-3 h-3 text-muted-foreground" /> //note
            </button>

            <div className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowDetails(!showDetails)}
                className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition flex items-center gap-1 ${
                  showDetails
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted/40 hover:bg-muted text-muted-foreground hover:text-foreground"
                }`}
                title="Toggle full details panel"
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>{showDetails ? "Collapse" : "Attributes"}</span>
                {(fields.dateId ||
                  fields.scheduledTime ||
                  fields.priority ||
                  fields.recurrence ||
                  fields.notes ||
                  fields.estimatedMinutes ||
                  fields.categoryId ||
                  fields.segmentId) && (
                  <span className="rounded-full bg-white/20 px-1 text-[9px]">
                    Set
                  </span>
                )}
              </button>

              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition"
                  title="Close"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </form>
      </div>

      {/* Spotlight Modals */}
      <DurationDialModal
        isOpen={isDurationModalOpen}
        initialMinutes={effectiveEstimatedMinutes || 25}
        onClose={() => setIsDurationModalOpen(false)}
        onSave={(mins) => {
          setFields((f) => ({ ...f, estimatedMinutes: mins }));
        }}
      />

      <RecurrencePickerModal
        isOpen={isRecurrenceModalOpen}
        initialRecurrence={effectiveRecurrence}
        onClose={() => setIsRecurrenceModalOpen(false)}
        onSave={(rec) => {
          setFields((f) => ({ ...f, recurrence: rec }));
        }}
      />

      <CategoryManagerModal
        isOpen={isCategoryModalOpen}
        selectedCategoryId={effectiveCategoryId}
        onClose={() => setIsCategoryModalOpen(false)}
        onSelectCategory={(catId) => {
          setFields((f) => ({ ...f, categoryId: catId || undefined }));
        }}
      />

      <SegmentPickerModal
        isOpen={isSegmentModalOpen}
        availableSegments={availableSegments}
        selectedSegmentId={effectiveSegmentId}
        onClose={() => setIsSegmentModalOpen(false)}
        onSelectSegment={(segId, segName) => {
          setFields((f) => ({ ...f, segmentId: segId, segmentName: segName }));
        }}
      />

      <PriorityPickerModal
        isOpen={isPriorityModalOpen}
        selectedPriority={effectivePriority}
        onClose={() => setIsPriorityModalOpen(false)}
        onSelectPriority={(prio) => {
          setFields((f) => ({ ...f, priority: prio }));
        }}
      />
    </>
  );
}
