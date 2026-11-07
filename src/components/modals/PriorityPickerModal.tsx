import React from 'react';
import { X, Flag, AlertCircle, Check, ArrowDown, ArrowUp } from 'lucide-react';
import { TaskPriority } from '../../types/tasks';

interface PriorityPickerModalProps {
  isOpen: boolean;
  selectedPriority?: TaskPriority;
  onClose: () => void;
  onSelectPriority: (priority?: TaskPriority) => void;
}

export function PriorityPickerModal({
  isOpen,
  selectedPriority,
  onClose,
  onSelectPriority,
}: PriorityPickerModalProps) {
  if (!isOpen) return null;

  const options: Array<{
    id: TaskPriority | 'none';
    label: string;
    sub: string;
    quadrant: string;
    color: string;
    border: string;
    bg: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 1,
      label: 'Priority 1 · Urgent & Important',
      sub: 'Do First · High Impact Today',
      quadrant: 'Q1 Do First',
      color: 'text-rose-400',
      border: 'border-rose-500/50',
      bg: 'bg-rose-500/10',
      icon: AlertCircle,
    },
    {
      id: 2,
      label: 'Priority 2 · Important',
      sub: 'Schedule · Strategic & Goal Work',
      quadrant: 'Q2 Schedule',
      color: 'text-amber-400',
      border: 'border-amber-500/50',
      bg: 'bg-amber-500/10',
      icon: ArrowUp,
    },
    {
      id: 3,
      label: 'Priority 3 · Normal / Low',
      sub: 'Delegate / Quick Win',
      quadrant: 'Q3 Quick Tasks',
      color: 'text-sky-400',
      border: 'border-sky-500/50',
      bg: 'bg-sky-500/10',
      icon: ArrowDown,
    },
    {
      id: 'none',
      label: 'No Priority Assigned',
      sub: 'Uncategorized backlog item',
      quadrant: 'Standard',
      color: 'text-muted-foreground',
      border: 'border-border/60',
      bg: 'bg-muted/20',
      icon: Flag,
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 surface-tint animate-in fade-in duration-200">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="priority-modal-title"
        className="app-popup-surface relative w-full max-w-sm rounded-3xl border border-border/80 bg-card p-6 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between pb-3 border-b border-border/50">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-rose-500/15 text-rose-500">
              <Flag className="w-5 h-5" />
            </div>
            <div>
              <h2 id="priority-modal-title" className="text-base font-bold text-foreground">
                Task Priority
              </h2>
              <p className="text-xs text-muted-foreground">
                Eisenhower matrix urgency & importance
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

        <div className="space-y-2">
          {options.map((opt) => {
            const isSelected =
              opt.id === 'none'
                ? !selectedPriority
                : selectedPriority === opt.id;
            const Icon = opt.icon;

            return (
              <button
                key={String(opt.id)}
                type="button"
                onClick={() => {
                  onSelectPriority(opt.id === 'none' ? undefined : (opt.id as TaskPriority));
                  onClose();
                }}
                className={`w-full p-3 rounded-2xl border text-left text-xs transition flex items-center justify-between ${
                  isSelected
                    ? `${opt.border} ${opt.bg} font-bold shadow-sm`
                    : 'border-border/60 bg-muted/20 hover:bg-muted/40'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className={`p-2 rounded-xl ${opt.bg} ${opt.color}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <span className={`font-bold block ${opt.color}`}>
                      {opt.label}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      {opt.sub}
                    </span>
                  </div>
                </div>
                {isSelected && <Check className={`w-4 h-4 ${opt.color}`} />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
