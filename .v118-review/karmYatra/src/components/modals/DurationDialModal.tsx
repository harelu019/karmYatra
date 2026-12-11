import { advanceDialMinutes, snapDialMinutes } from '@/utils/durationDial';
import { CaptureDialog } from '../capture/CaptureDialog';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { X, Clock, RotateCcw, Check, Sparkles } from 'lucide-react';

interface DurationDialModalProps {
  isOpen: boolean;
  initialMinutes?: number;
  onClose: () => void;
  onSave: (minutes: number) => void;
  title?: string;
  maxMinutes?: number;
}

const PRESETS = [
  { label: '15m', minutes: 15 },
  { label: '25m', sub: 'Pomo', minutes: 25 },
  { label: '45m', minutes: 45 },
  { label: '60m', sub: '1 hr', minutes: 60 },
  { label: '90m', sub: 'Flow', minutes: 90 },
  { label: '120m', sub: '2 hrs', minutes: 120 },
];

export function DurationDialModal({
  isOpen,
  initialMinutes = 25,
  onClose,
  onSave,
  title = 'Set Estimated Duration',
  maxMinutes = 720,
}: DurationDialModalProps) {
  const [minutes, setMinutes] = useState<number>(initialMinutes || 25);
  const [isDragging, setIsDragging] = useState(false);
  const [manualInput, setManualInput] = useState<string>(String(initialMinutes || 25));

  const dialRef = useRef<SVGSVGElement | null>(null);
  const [dialNode, setDialNode] = useState<SVGSVGElement | null>(null);
  const rawMinutes = useRef(initialMinutes || 25);
  const dragging = useRef<number | null>(null);
  const prevAngleRef = useRef<number | null>(null);

  useEffect(() => {
    if (isOpen) {
      const val = Math.max(1, Math.min(maxMinutes, initialMinutes || 25));
      rawMinutes.current = val;
      setMinutes(val);
      setManualInput(String(val));
      prevAngleRef.current = null;
    }
  }, [isOpen, initialMinutes, maxMinutes]);

  // Center & radius of SVG dial
  const size = 260;
  const strokeWidth = 14;
  const radius = (size - strokeWidth * 2) / 2;
  const center = size / 2;

  // Max scale for single circle is 120m, but wraps up to 720m (12 hours)
  const maxDialMinutes = 120;
  const progressRatio = Math.min(1, (minutes % maxDialMinutes || (minutes >= maxDialMinutes ? maxDialMinutes : 0)) / maxDialMinutes);
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - progressRatio * circumference;

  // Knob indicator position
  const knobAngleRad = (progressRatio * 360 - 90) * (Math.PI / 180);
  const knobX = center + radius * Math.cos(knobAngleRad);
  const knobY = center + radius * Math.sin(knobAngleRad);

  const calculateAngle = useCallback((clientX: number, clientY: number): number => {
    if (!dialRef.current) return 0;
    const rect = dialRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    if (deg < 0) deg += 360;
    return deg;
  }, []);

  const commit = useCallback((value: number) => {
    const next = Math.max(1, Math.min(maxMinutes, value));
    rawMinutes.current = next;
    setMinutes(next);
    setManualInput(String(next));
  }, [maxMinutes]);

  // Keep fractional travel; rounding each pointer event used to discard small moves.
  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || dragging.current !== null) return;
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragging.current = e.pointerId;
    setIsDragging(true);
    prevAngleRef.current = calculateAngle(e.clientX, e.clientY);
    rawMinutes.current = minutes;
  };
  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragging.current !== e.pointerId) return;
    const angle = calculateAngle(e.clientX, e.clientY);
    rawMinutes.current = advanceDialMinutes(rawMinutes.current, prevAngleRef.current ?? angle, angle, maxMinutes);
    const next = snapDialMinutes(rawMinutes.current, maxMinutes);
    setMinutes(next);
    setManualInput(String(next));
    prevAngleRef.current = angle;
  };
  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragging.current !== e.pointerId) return;
    dragging.current = null;
    setIsDragging(false);
    prevAngleRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  // Native non-passive listener prevents wheel gestures from scrolling the dialog.
  useEffect(() => {
    const dial = dialNode;
    if (!isOpen || !dial) return;
    let travel = 0;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      event.preventDefault();
      travel += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 260 : 1);
      if (Math.abs(travel) < 30) return;
      const steps = Math.trunc(travel / 30);
      travel -= steps * 30;
      commit(rawMinutes.current - steps * 5);
    };
    dial.addEventListener('wheel', wheel, { passive: false });
    return () => dial.removeEventListener('wheel', wheel);
  }, [isOpen, commit, dialNode]);

  const handlePresetClick = (presetMins: number) => {
    commit(presetMins);
  };

  const handleManualChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setManualInput(e.target.value);
    const num = parseInt(e.target.value, 10);
    if (!isNaN(num) && num > 0) {
      commit(num);
    }
  };

  const handleSave = () => {
    onSave(minutes);
    onClose();
  };

  const attachDial = useCallback((node: SVGSVGElement | null) => { dialRef.current = node; setDialNode(node); }, []);

  const hours = Math.floor(minutes / 60);
  const remainingMins = minutes % 60;
  const pomodoroUnits = (minutes / 25).toFixed(1);

  return (
    <CaptureDialog open={isOpen} onClose={onClose} title={title}
      className="app-popup-surface max-w-sm rounded-3xl border border-border/80 bg-card p-6 shadow-2xl space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border/50">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-amber-500/15 text-amber-500">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">{title}</h2>
              <p className="text-xs text-muted-foreground">
                Drag, scroll, use arrow keys, or tap presets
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

        {/* Circular Rotary Dial */}
        <div className="flex flex-col items-center justify-center py-2 select-none">
          <div className="relative flex items-center justify-center">
            <svg
              ref={attachDial}
              width={size}
              height={size}
              role="slider" tabIndex={0} aria-label={title} aria-valuemin={1} aria-valuemax={maxMinutes} aria-valuenow={minutes} aria-valuetext={`${minutes} minutes`}
              className={`touch-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-primary ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
              onKeyDown={event => {
                const delta = event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 5 : event.key === 'ArrowDown' || event.key === 'ArrowLeft' ? -5 : 0;
                if (delta || event.key === 'Home' || event.key === 'End') { event.preventDefault(); commit(event.key === 'Home' ? 1 : event.key === 'End' ? maxMinutes : minutes + delta); }
              }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onLostPointerCapture={handlePointerUp}
            >
              {/* Background track circle */}
              <circle
                cx={center}
                cy={center}
                r={radius}
                fill="transparent"
                stroke="currentColor"
                strokeWidth={strokeWidth}
                className="text-muted/30"
              />

              {/* Ticks around the circle */}
              {Array.from({ length: 24 }).map((_, i) => {
                const tickAngle = (i * 15 - 90) * (Math.PI / 180);
                const isMajor = i % 6 === 0;
                const innerR = radius - (isMajor ? 12 : 6);
                const outerR = radius - 2;
                const x1 = center + innerR * Math.cos(tickAngle);
                const y1 = center + innerR * Math.sin(tickAngle);
                const x2 = center + outerR * Math.cos(tickAngle);
                const y2 = center + outerR * Math.sin(tickAngle);
                return (
                  <line
                    key={i}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="currentColor"
                    strokeWidth={isMajor ? 2.5 : 1.2}
                    className={isMajor ? 'text-foreground/40' : 'text-muted-foreground/20'}
                  />
                );
              })}

              {/* Animated Progress Arc */}
              <circle
                cx={center}
                cy={center}
                r={radius}
                fill="transparent"
                stroke="url(#dialGradient)"
                strokeWidth={strokeWidth}
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
                transform={`rotate(-90 ${center} ${center})`}
                className="transition-[stroke-dashoffset] duration-75"
              />

              {/* Glowing Knob */}
              <circle
                cx={knobX}
                cy={knobY}
                r={strokeWidth / 1.3}
                fill="currentColor"
                className="text-amber-400 filter drop-shadow-[0_0_8px_rgba(245,158,11,0.6)]"
              />
              <circle
                cx={knobX}
                cy={knobY}
                r={strokeWidth / 3}
                fill="#ffffff"
              />

              <defs>
                <linearGradient id="dialGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#f59e0b" />
                  <stop offset="100%" stopColor="#d97706" />
                </linearGradient>
              </defs>
            </svg>

            {/* Digital Center Readout */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
              <div className="text-3xl font-extrabold font-mono tabular-nums text-foreground tracking-tight">
                {hours > 0 ? `${hours}h ${remainingMins}m` : `${minutes}m`}
              </div>
              <div className="text-[11px] font-medium text-amber-500/90 mt-0.5">
                ≈ {pomodoroUnits} Pomodoros
              </div>
              <div className="text-[10px] text-muted-foreground/70 mt-1 uppercase tracking-wider font-semibold">
                Drag knob to scrub
              </div>
            </div>
          </div>
        </div>

        {/* Quick Presets */}
        <div className="space-y-2">
          <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
            Quick Presets
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {PRESETS.filter(p => p.minutes <= maxMinutes).map((p) => {
              const active = minutes === p.minutes;
              return (
                <button
                  key={p.minutes}
                  type="button"
                  onClick={() => handlePresetClick(p.minutes)}
                  className={`flex flex-col items-center justify-center py-2 px-1 rounded-xl text-xs font-semibold transition border ${
                    active
                      ? 'border-amber-500 bg-amber-500/15 text-amber-400 font-bold shadow-sm'
                      : 'border-border/60 bg-muted/20 text-foreground hover:bg-muted/50'
                  }`}
                >
                  <span>{p.label}</span>
                  {p.sub && (
                    <span className="text-[9px] text-muted-foreground font-normal">
                      {p.sub}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Manual Input Fallback */}
        <div className="flex items-center justify-between p-2.5 rounded-xl border border-border/60 bg-muted/20">
          <label htmlFor="manual-minutes-input" className="text-xs text-muted-foreground font-medium">
            Exact minutes:
          </label>
          <div className="flex items-center gap-1.5">
            <input
              id="manual-minutes-input"
              type="number"
              min="1"
              max={maxMinutes}
              value={manualInput}
              onChange={handleManualChange}
              className="w-16 h-8 text-center rounded-lg border border-border bg-card text-xs font-mono font-bold text-foreground focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
            />
            <span className="text-xs text-muted-foreground">mins</span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 pt-2 border-t border-border/50">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border border-border text-xs font-semibold text-foreground hover:bg-muted transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-md shadow-amber-500/20"
          >
            <Check className="w-4 h-4" /> Apply Duration
          </button>
        </div>
    </CaptureDialog>
  );
}
