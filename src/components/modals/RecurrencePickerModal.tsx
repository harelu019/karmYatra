import { DateField } from '@/components/ui/date-field';
import { CaptureDialog } from '../capture/CaptureDialog';
import React, { useState, useEffect } from 'react';
import { X, Repeat, Calendar, Check, Ban, Hash, Sparkles } from 'lucide-react';
import { TaskRecurrence } from '../../types/tasks';
import { getRecurrenceLabel } from '../../utils/taskRecurrence';

interface RecurrencePickerModalProps {
  isOpen: boolean;
  initialRecurrence?: TaskRecurrence | null;
  onClose: () => void;
  onSave: (recurrence: TaskRecurrence | undefined) => void;
}

type EndConditionType = 'never' | 'on_date' | 'after_occurrences';

export function RecurrencePickerModal({
  isOpen,
  initialRecurrence,
  onClose,
  onSave,
}: RecurrencePickerModalProps) {
  const [type, setType] = useState<TaskRecurrence['type'] | 'none'>(
    initialRecurrence?.type ?? 'none'
  );
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>(
    initialRecurrence?.daysOfWeek ?? [new Date().getDay()]
  );
  const [intervalDays, setIntervalDays] = useState<number>(
    initialRecurrence?.intervalDays ?? 2
  );

  const [endCondition, setEndCondition] = useState<EndConditionType>(() => {
    if (initialRecurrence?.endsOnDate) return 'on_date';
    if (initialRecurrence?.endsAfterOccurrences) return 'after_occurrences';
    return 'never';
  });

  const [endsOnDate, setEndsOnDate] = useState<string>(
    initialRecurrence?.endsOnDate ?? ''
  );
  const [endsAfterOccurrences, setEndsAfterOccurrences] = useState<number>(
    initialRecurrence?.endsAfterOccurrences ?? 10
  );

  useEffect(() => {
    if (!isOpen) return;
    if (initialRecurrence) {
      setType(initialRecurrence.type);
      setDaysOfWeek(initialRecurrence.daysOfWeek ?? [new Date().getDay()]);
      setIntervalDays(initialRecurrence.intervalDays ?? 2);
      setEndsOnDate(initialRecurrence.endsOnDate ?? '');
      setEndsAfterOccurrences(initialRecurrence.endsAfterOccurrences ?? 10);
      if (initialRecurrence.endsOnDate) {
        setEndCondition('on_date');
      } else if (initialRecurrence.endsAfterOccurrences) {
        setEndCondition('after_occurrences');
      } else {
        setEndCondition('never');
      }
    } else {
      setType('none');
      setDaysOfWeek([new Date().getDay()]);
      setIntervalDays(2);
      setEndCondition('never');
      setEndsOnDate('');
      setEndsAfterOccurrences(10);
    }
  }, [isOpen, initialRecurrence]);


  const toggleDay = (dayIndex: number) => {
    setDaysOfWeek((prev) => {
      if (prev.includes(dayIndex)) {
        if (prev.length === 1) return prev; // Keep at least one day
        return prev.filter((d) => d !== dayIndex).sort();
      }
      return [...prev, dayIndex].sort();
    });
  };

  const handleApply = () => {
    if (type === 'none') {
      onSave(undefined);
      onClose();
      return;
    }

    const result: TaskRecurrence = {
      type,
      ...(type === 'specific_days' ? { daysOfWeek } : {}),
      ...(type === 'interval' ? { intervalDays: Math.max(1, intervalDays) } : {}),
      ...(initialRecurrence?.parentSeriesId
        ? { parentSeriesId: initialRecurrence.parentSeriesId }
        : {}),
      endsOnDate: endCondition === 'on_date' && endsOnDate ? endsOnDate : null,
      endsAfterOccurrences:
        endCondition === 'after_occurrences' && endsAfterOccurrences > 0
          ? endsAfterOccurrences
          : null,
    };

    onSave(result);
    onClose();
  };

  const handleClear = () => {
    onSave(undefined);
    onClose();
  };

  // Preview recurrence label
  const previewRecurrence: TaskRecurrence | null =
    type === 'none'
      ? null
      : {
          type,
          ...(type === 'specific_days' ? { daysOfWeek } : {}),
          ...(type === 'interval' ? { intervalDays } : {}),
          endsOnDate: endCondition === 'on_date' && endsOnDate ? endsOnDate : null,
          endsAfterOccurrences:
            endCondition === 'after_occurrences' ? endsAfterOccurrences : null,
        };

  const previewText = getRecurrenceLabel(previewRecurrence);

  const dayLabels = [
    { label: 'S', name: 'Sunday', index: 0 },
    { label: 'M', name: 'Monday', index: 1 },
    { label: 'T', name: 'Tuesday', index: 2 },
    { label: 'W', name: 'Wednesday', index: 3 },
    { label: 'T', name: 'Thursday', index: 4 },
    { label: 'F', name: 'Friday', index: 5 },
    { label: 'S', name: 'Saturday', index: 6 },
  ];

  return (
    <CaptureDialog open={isOpen} onClose={onClose} title="Recurrence rules" className="app-popup-surface max-w-md max-h-[90vh] overflow-y-auto rounded-3xl border border-border/80 bg-card p-6 shadow-2xl space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border/50">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-purple-500/15 text-purple-500">
              <Repeat className="w-5 h-5" />
            </div>
            <div>
              <h2 id="recurrence-modal-title" className="text-base font-bold text-foreground">
                Task Recurrence Rules
              </h2>
              <p className="text-xs text-muted-foreground">
                Repeat rhythm & expiration conditions
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Recurrence Frequency Selector */}
        <div className="space-y-2">
          <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
            Frequency Pattern
          </label>
          <div className="grid grid-cols-2 gap-2">
            {[
              { id: 'none', label: 'Never', desc: 'One-time task' },
              { id: 'daily', label: 'Daily', desc: 'Every day' },
              { id: 'weekdays', label: 'Weekdays', desc: 'Mon through Fri' },
              { id: 'specific_days', label: 'Selected Days', desc: 'Custom days of week' },
              { id: 'interval', label: 'Custom Interval', desc: 'Every N days' },
            ].map((opt) => {
              const active = type === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setType(opt.id as any)}
                  className={`p-3 rounded-2xl border text-left transition flex flex-col justify-between ${
                    active
                      ? 'border-purple-500 bg-purple-500/10 text-purple-400 font-semibold shadow-sm'
                      : 'border-border/60 bg-muted/20 text-foreground hover:bg-muted/40'
                  }`}
                >
                  <span className="text-xs font-bold">{opt.label}</span>
                  <span className="text-[10px] text-muted-foreground mt-0.5">
                    {opt.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Specific Days Selector */}
        {type === 'specific_days' && (
          <div className="p-3.5 rounded-2xl border border-purple-500/30 bg-purple-500/5 space-y-2 animate-in fade-in">
            <span className="text-xs font-semibold text-foreground">
              Select active days of week:
            </span>
            <div className="flex gap-1.5 justify-between">
              {dayLabels.map((d) => {
                const isSelected = daysOfWeek.includes(d.index);
                return (
                  <button
                    key={d.index}
                    type="button"
                    onClick={() => toggleDay(d.index)}
                    title={d.name}
                    className={`w-9 h-9 rounded-xl border text-xs font-bold transition flex items-center justify-center ${
                      isSelected
                        ? 'border-purple-500 bg-purple-500 text-white shadow-sm'
                        : 'border-border/60 bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Interval Days Selector */}
        {type === 'interval' && (
          <div className="p-3.5 rounded-2xl border border-purple-500/30 bg-purple-500/5 flex items-center justify-between animate-in fade-in">
            <span className="text-xs font-semibold text-foreground">
              Repeat every:
            </span>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="1"
                max="365"
                value={intervalDays}
                onChange={(e) =>
                  setIntervalDays(Math.max(1, Number(e.target.value) || 1))
                }
                className="w-16 h-8 text-center rounded-lg border border-border bg-card text-xs font-mono font-bold text-foreground focus:outline-none focus:border-purple-500"
              />
              <span className="text-xs text-muted-foreground">days</span>
            </div>
          </div>
        )}

        {/* End Condition Section */}
        {type !== 'none' && (
          <div className="space-y-2.5 pt-2 border-t border-border/50">
            <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
              Recurrence End Limit
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { id: 'never', label: 'Never ends', icon: Ban },
                { id: 'on_date', label: 'On date', icon: Calendar },
                { id: 'after_occurrences', label: 'After N times', icon: Hash },
              ].map((cond) => {
                const active = endCondition === cond.id;
                const Icon = cond.icon;
                return (
                  <button
                    key={cond.id}
                    type="button"
                    onClick={() => setEndCondition(cond.id as EndConditionType)}
                    className={`py-2 px-2.5 rounded-xl border text-xs font-medium transition flex items-center justify-center gap-1.5 ${
                      active
                        ? 'border-purple-500 bg-purple-500/15 text-purple-400 font-bold'
                        : 'border-border/60 bg-muted/20 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{cond.label}</span>
                  </button>
                );
              })}
            </div>

            {endCondition === 'on_date' && (
              <div className="p-3 rounded-2xl border border-border/60 bg-muted/20 space-y-2 animate-in fade-in">
                <span className="text-xs text-muted-foreground">
                  Task series ceases after this date:
                </span>
                <DateField
                  value={endsOnDate}
                  onChange={(e) => setEndsOnDate(e.target.value)}
                  className="w-full h-9 rounded-xl border border-border bg-card px-3 text-xs text-foreground focus:outline-none focus:border-purple-500"
                />
              </div>
            )}

            {endCondition === 'after_occurrences' && (
              <div className="p-3 rounded-2xl border border-border/60 bg-muted/20 flex items-center justify-between animate-in fade-in">
                <span className="text-xs text-muted-foreground">
                  Stop after total occurrences:
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min="1"
                    max="1000"
                    value={endsAfterOccurrences}
                    onChange={(e) =>
                      setEndsAfterOccurrences(
                        Math.max(1, Number(e.target.value) || 1)
                      )
                    }
                    className="w-16 h-8 text-center rounded-lg border border-border bg-card text-xs font-mono font-bold text-foreground focus:outline-none focus:border-purple-500"
                  />
                  <span className="text-xs text-muted-foreground">times</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Human-Readable Live Summary */}
        <div className="p-3 rounded-2xl border border-border/60 bg-muted/30 flex items-start gap-2 text-xs">
          <Sparkles className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <span className="text-foreground font-medium block">{previewText}</span>
            {initialRecurrence && (
              <span className="text-[11px] text-muted-foreground block">
                {type === 'none'
                  ? 'Saving Never converts this repeating series into a normal one-time task.'
                  : 'Click Clear / Never to stop repeating and turn this series into a one-time task.'}
              </span>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 pt-2 border-t border-border/50">
          <button
            type="button"
            onClick={handleClear}
            className="py-2.5 px-3 rounded-xl border border-border/70 text-xs font-semibold text-rose-400 hover:bg-rose-500/10 transition"
          >
            Clear / Never
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border border-border text-xs font-semibold text-foreground hover:bg-muted transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="flex-1 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-md shadow-purple-500/20"
          >
            <Check className="w-4 h-4" /> Save Rule
          </button>
        </div>
    </CaptureDialog>
  );
}
