import React from 'react';
import { X, Layers, Clock, Check } from 'lucide-react';
import { TimeSegment } from '../../types/habits';

interface SegmentPickerModalProps {
  isOpen: boolean;
  availableSegments: TimeSegment[];
  selectedSegmentId?: string;
  onClose: () => void;
  onSelectSegment: (segmentId?: string, segmentName?: string) => void;
}

export function SegmentPickerModal({
  isOpen,
  availableSegments,
  selectedSegmentId,
  onClose,
  onSelectSegment,
}: SegmentPickerModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 surface-tint animate-in fade-in duration-200">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="segment-modal-title"
        className="app-popup-surface relative w-full max-w-sm rounded-3xl border border-border/80 bg-card p-6 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between pb-3 border-b border-border/50">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-500">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h2 id="segment-modal-title" className="text-base font-bold text-foreground">
                Daily Time Segment
              </h2>
              <p className="text-xs text-muted-foreground">
                Attach task to a planned schedule block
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

        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
          {/* No Segment */}
          <button
            type="button"
            onClick={() => {
              onSelectSegment(undefined, undefined);
              onClose();
            }}
            className={`w-full p-3 rounded-2xl border text-left text-xs transition flex items-center justify-between ${
              !selectedSegmentId
                ? 'border-emerald-500 bg-emerald-500/10 text-emerald-400 font-bold shadow-sm'
                : 'border-border/60 bg-muted/20 text-foreground hover:bg-muted/40'
            }`}
          >
            <div>
              <span className="font-bold block">No Segment Attached</span>
              <span className="text-[10px] text-muted-foreground">
                General task throughout the day
              </span>
            </div>
            {!selectedSegmentId && <Check className="w-4 h-4 text-emerald-400" />}
          </button>

          {availableSegments.map((seg) => {
            const isSelected = selectedSegmentId === seg.id;
            return (
              <button
                key={seg.id}
                type="button"
                onClick={() => {
                  onSelectSegment(seg.id, seg.name);
                  onClose();
                }}
                className={`w-full p-3 rounded-2xl border text-left text-xs transition flex items-center justify-between ${
                  isSelected
                    ? 'border-emerald-500 bg-emerald-500/10 text-emerald-400 font-bold shadow-sm'
                    : 'border-border/60 bg-muted/20 text-foreground hover:bg-muted/40'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-2.5 h-7 rounded-full shrink-0 bg-emerald-500/80" />
                  <div>
                    <span className="font-bold block text-foreground">
                      {seg.name}
                    </span>
                    <span className="text-[10px] text-muted-foreground flex items-center gap-1 font-mono">
                      <Clock className="w-3 h-3" /> {seg.startTime} – {seg.endTime}
                    </span>
                  </div>
                </div>
                {isSelected && <Check className="w-4 h-4 text-emerald-400" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
