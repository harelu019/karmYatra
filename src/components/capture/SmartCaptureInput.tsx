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
    dateId?: string; scheduledTime?: string; estimatedMinutes?: number;
    categoryId?: string; segmentId?: string; priority?: TaskPriority;
    recurrence?: TaskRecurrence; notes?: string;
  }>({ scheduledTime: defaultScheduledTime });
  const inputRef = useRef<HTMLInputElement>(null);
  const { categories, addCategory } = useCategories();
  const { segments } = useHabits();

  useEffect(() => {
    if (autoFocus && inputRef.current) {
      inputRef.current.focus();
    }
  }, [autoFocus]);

  // Extract available segments for target date
  const availableSegments = useMemo(() => {
    return (segments || []).map((s: TimeSegment) => ({
      id: s.id,
      name: s.name,
    }));
  }, [segments]);

  const parsed: ParsedCaptureResult = useMemo(() => {
    return parseSmartCapture(rawText, {
      availableCategories: categories,
      availableSegments,
    });
  }, [rawText, categories, availableSegments]);

  // Quick insertion helpers for symbols
  const insertSymbol = (sym: string) => {
    if (!inputRef.current) return;
    const input = inputRef.current;
    const start = input.selectionStart || rawText.length;
    const end = input.selectionEnd || rawText.length;
    const textBefore = rawText.slice(0, start);
    const textAfter = rawText.slice(end);
    const needLeadingSpace = textBefore.length > 0 && !textBefore.endsWith(" ");
    const inserted = `${needLeadingSpace ? " " : ""}${sym}`;
    const nextText = `${textBefore}${inserted}${textAfter}`;
    setRawText(nextText);

    setTimeout(() => {
      input.focus();
      const pos = start + inserted.length;
      input.setSelectionRange(pos, pos);
    }, 10);
  };

  // Remove a specific token from the input
  const removeToken = (token: ParsedCaptureToken) => {
    const nextText = rawText.replace(token.raw, "").replace(/\s+/g, " ").trim();
    setRawText(nextText);
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const title = parsed.title.trim();
    if (!title || !onAddTask) return;

    let finalCategoryId = parsed.categoryId || defaultCategoryId;

    // If new category was requested (#name), create it on the fly!
    if (parsed.isNewCategory && parsed.categoryName) {
      try {
        const created = await addCategory({
          name: parsed.categoryName,
          color: "#8b5cf6",
          icon: "Bookmark",
          isSubject: false,
        });
        finalCategoryId = created.id;
      } catch (err) {
        console.warn("Failed to create category on the fly:", err);
      }
    }

    const newTask: NewSegmentTask = {
      title,
      dateId: fields.dateId ?? parsed.dateId ?? defaultDateId ?? getTodayId(),
      segmentId: fields.segmentId ?? parsed.segmentId ?? defaultSegmentId ?? "",
      segmentName: availableSegments.find((s) => s.id === fields.segmentId)?.name ?? parsed.segmentName ?? defaultSegmentName ?? "",
      scheduledTime: fields.scheduledTime ?? defaultScheduledTime,
      estimatedMinutes: fields.estimatedMinutes ?? parsed.estimatedMinutes,
      categoryId: fields.categoryId ?? finalCategoryId,
      priority: fields.priority ?? parsed.priority,
      notes: fields.notes ?? parsed.notes,
      recurrence: fields.recurrence ?? parsed.recurrence,
    };

    await onAddTask(newTask);
    setRawText("");
    setFields({});
    if (onClose) onClose();
  };

  const pomodoros = parsed.estimatedMinutes
    ? (parsed.estimatedMinutes / 25).toFixed(1)
    : null;

  return (
    <div
      className={`rounded-2xl border border-border/70 bg-card/90 backdrop-blur-xl p-3 shadow-xl transition-all ${className}`}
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
              className="absolute right-2 p-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition shadow-sm"
              title="Add task (Enter)"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>

        {showDetails && <div className="grid gap-3 rounded-2xl border border-border/60 bg-background/45 p-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-[11px] font-semibold text-muted-foreground">Day
            <input type="date" value={fields.dateId ?? parsed.dateId ?? defaultDateId ?? getTodayId()} onChange={(e) => setFields((f) => ({ ...f, dateId: e.target.value || getTodayId() }))} className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs text-foreground" />
          </label>
          <label className="space-y-1 text-[11px] font-semibold text-muted-foreground">Start time
            <input type="time" value={fields.scheduledTime ?? defaultScheduledTime ?? ''} onChange={(e) => setFields((f) => ({ ...f, scheduledTime: e.target.value }))} className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs text-foreground" />
          </label>
          <label className="space-y-1 text-[11px] font-semibold text-muted-foreground">Estimate (minutes)
            <input type="number" min="1" max="1440" value={fields.estimatedMinutes ?? parsed.estimatedMinutes ?? ''} onChange={(e) => setFields((f) => ({ ...f, estimatedMinutes: e.target.value ? Number(e.target.value) : undefined }))} className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs text-foreground" />
          </label>
          <label className="space-y-1 text-[11px] font-semibold text-muted-foreground">Priority
            <select value={fields.priority ?? parsed.priority ?? ''} onChange={(e) => setFields((f) => ({ ...f, priority: e.target.value ? Number(e.target.value) as TaskPriority : undefined }))} className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs text-foreground"><option value="">None</option><option value="1">High</option><option value="2">Medium</option><option value="3">Low</option></select>
          </label>
          <label className="space-y-1 text-[11px] font-semibold text-muted-foreground">Category
            <select value={fields.categoryId ?? parsed.categoryId ?? defaultCategoryId ?? ''} onChange={(e) => setFields((f) => ({ ...f, categoryId: e.target.value }))} className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs text-foreground"><option value="">None</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </label>
          <label className="space-y-1 text-[11px] font-semibold text-muted-foreground">Segment
            <select value={fields.segmentId ?? parsed.segmentId ?? defaultSegmentId ?? ''} onChange={(e) => setFields((f) => ({ ...f, segmentId: e.target.value }))} className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs text-foreground"><option value="">No segment</option>{availableSegments.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
          <label className="space-y-1 text-[11px] font-semibold text-muted-foreground">Repeat
            <select value={fields.recurrence?.type ?? parsed.recurrence?.type ?? ''} onChange={(e) => setFields((f) => ({ ...f, recurrence: e.target.value ? { type: e.target.value as TaskRecurrence['type'], ...(e.target.value === 'interval' ? { intervalDays: 2 } : {}), ...(e.target.value === 'specific_days' ? { daysOfWeek: [new Date().getDay()] } : {}) } : undefined }))} className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs text-foreground"><option value="">Never</option><option value="daily">Daily</option><option value="weekdays">Weekdays</option><option value="specific_days">Selected days</option><option value="interval">Every few days</option></select>
          </label>
          {(fields.recurrence?.type === 'interval') && <label className="space-y-1 text-[11px] font-semibold text-muted-foreground">Every N days<input type="number" min="2" max="365" value={fields.recurrence.intervalDays ?? 2} onChange={(e) => setFields((f) => ({ ...f, recurrence: { type: 'interval', intervalDays: Math.max(2, Number(e.target.value) || 2) } }))} className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs text-foreground" /></label>}
          {(fields.recurrence?.type === 'specific_days') && <fieldset className="space-y-1 sm:col-span-2"><legend className="text-[11px] font-semibold text-muted-foreground">Repeat on</legend><div className="flex gap-1">{['S','M','T','W','T','F','S'].map((day, index) => <button key={index} type="button" aria-label={['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][index]} aria-pressed={fields.recurrence?.daysOfWeek?.includes(index) ?? false} onClick={() => setFields((f) => { const days = f.recurrence?.daysOfWeek ?? []; return { ...f, recurrence: { type: 'specific_days', daysOfWeek: days.includes(index) ? days.filter((d) => d !== index) : [...days, index].sort() } }; })} className={`h-8 w-8 rounded-lg border text-xs ${fields.recurrence?.daysOfWeek?.includes(index) ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground'}`}>{day}</button>)}</div></fieldset>}
          <label className="space-y-1 text-[11px] font-semibold text-muted-foreground sm:col-span-2 lg:col-span-4">Note
            <textarea rows={2} value={fields.notes ?? parsed.notes ?? ''} onChange={(e) => setFields((f) => ({ ...f, notes: e.target.value }))} placeholder="A little context for future you…" className="w-full resize-y rounded-lg border border-border bg-card p-2 text-xs text-foreground" />
          </label>
        </div>}

        {/* Quick Symbol Toolbar for Touch/Mobile & Desktop */}
        <div className="flex flex-wrap items-center gap-1.5 pb-1 text-xs text-muted-foreground">
          <span className="text-[10px] uppercase font-semibold text-muted-foreground/60 mr-1 select-none">
            Add:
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
            title="Duration (~1h30m, ~45m)"
          >
            <Clock className="w-3 h-3 text-amber-400" /> ~time
          </button>
          <button
            type="button"
            onClick={() => insertSymbol("#")}
            className="px-2 py-1 rounded-lg bg-muted/60 hover:bg-muted font-mono hover:text-foreground transition flex items-center gap-1 text-[11px]"
            title="Category (#work, #personal)"
          >
            <Tag className="w-3 h-3 text-purple-400" /> #cat
          </button>
          <button
            type="button"
            onClick={() => insertSymbol(">")}
            className="px-2 py-1 rounded-lg bg-muted/60 hover:bg-muted font-mono hover:text-foreground transition flex items-center gap-1 text-[11px]"
            title="Segment (>morning, >focus)"
          >
            <FolderGit2 className="w-3 h-3 text-emerald-400" /> &gt;seg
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
            title="Recurrence (^daily, ^weekdays)"
          >
            <Repeat className="w-3 h-3 text-indigo-400" /> ^recur
          </button>
          <button
            type="button"
            onClick={() => insertSymbol("// ")}
            className="px-2 py-1 rounded-lg bg-muted/60 hover:bg-muted font-mono hover:text-foreground transition flex items-center gap-1 text-[11px]"
            title="Note (// your note here)"
          >
            <FileText className="w-3 h-3 text-muted-foreground" /> // note
          </button>
          <button type="button" onClick={() => setShowDetails((open) => !open)} aria-expanded={showDetails} className="ml-auto flex shrink-0 items-center gap-2 rounded-xl border border-primary/20 bg-primary/5 px-3 py-2 text-xs font-semibold text-primary transition hover:bg-primary/10">
            <SlidersHorizontal className="h-3.5 w-3.5" /> {showDetails ? 'Hide task details' : 'Set date, time and details'}
            {(fields.dateId || fields.scheduledTime || fields.priority || fields.recurrence || fields.notes) && <span className="rounded-full bg-primary/15 px-1.5">Set</span>}
          </button>
        </div>

        {/* Live Parsed Token Chips */}
        {parsed.tokens.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border/40">
            <span className="text-[10px] text-muted-foreground/70 font-semibold uppercase tracking-wider mr-1">
              Parsed:
            </span>

            {parsed.tokens.map((token, idx) => {
              let chipColor = "bg-muted text-foreground border-border/60";
              let Icon = Sparkles;

              if (token.type === "date") {
                chipColor =
                  "bg-sky-500/15 text-sky-400 border-sky-500/30 font-medium";
                Icon = Calendar;
              } else if (token.type === "duration") {
                chipColor =
                  "bg-amber-500/15 text-amber-400 border-amber-500/30 font-medium";
                Icon = Clock;
              } else if (token.type === "category") {
                chipColor =
                  "bg-purple-500/15 text-purple-400 border-purple-500/30 font-medium";
                Icon = Tag;
              } else if (token.type === "segment") {
                chipColor = token.warning
                  ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                  : "bg-emerald-500/15 text-emerald-400 border-emerald-500/30";
                Icon = FolderGit2;
              } else if (token.type === "priority") {
                chipColor =
                  "bg-rose-500/15 text-rose-400 border-rose-500/30 font-medium";
                Icon = AlertCircle;
              } else if (token.type === "recurrence") {
                chipColor =
                  "bg-indigo-500/15 text-indigo-400 border-indigo-500/30 font-medium";
                Icon = Repeat;
              } else if (token.type === "note") {
                chipColor = "bg-muted text-muted-foreground border-border/60";
                Icon = FileText;
              }

              return (
                <span
                  key={idx}
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs border ${chipColor}`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{token.label}</span>
                  <button
                    type="button"
                    onClick={() => removeToken(token)}
                    className="hover:opacity-75 transition ml-0.5"
                    title="Remove token"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}

            {pomodoros && (
              <span className="text-[11px] text-muted-foreground/70 font-mono ml-auto">
                ≈ {pomodoros} Pomodoro{Number(pomodoros) === 1 ? "" : "s"}
              </span>
            )}
          </div>
        )}

        {/* Warnings */}
        {parsed.warnings.length > 0 && (
          <div className="text-[11px] text-amber-400/90 flex items-center gap-1.5 pt-1">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{parsed.warnings.join("; ")}</span>
          </div>
        )}
      </form>
    </div>
  );
}
