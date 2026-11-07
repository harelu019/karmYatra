import React, { useState, useRef, useEffect, useCallback } from 'react';
import { X, Clock, RotateCcw, Check, Sparkles } from 'lucide-react';

interface DurationDialModalProps {
  isOpen: boolean;
  initialMinutes?: number;
  onClose: () => void;
  onSave: (minutes: number) => void;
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
}: DurationDialModalProps) {
  const [minutes, setMinutes] = useState<number>(initialMinutes || 25);
  const [isDragging, setIsDragging] = useState(false);
  const [manualInput, setManualInput] = useState<string>(String(initialMinutes || 25));

  const dialRef = useRef<SVGSVGElement | null>(null);
  const prevAngleRef = useRef<number | null>(null);

  useEffect(() => {
    if (isOpen) {
      const val = Math.max(1, Math.min(720, initialMinutes || 25));
      setMinutes(val);
      setManualInput(String(val));
      prevAngleRef.current = null;
    }
  }, [isOpen, initialMinutes]);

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

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    const angle = calculateAngle(e.clientX, e.clientY);
    prevAngleRef.current = angle;

    // Direct jump on initial click
    const approxMins = Math.round((angle / 360) * maxDialMinutes);
    const snapped = Math.max(5, Math.round(approxMins / 5) * 5);
    setMinutes(snapped);
    setManualInput(String(snapped));
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isDragging) return;
    const currentAngle = calculateAngle(e.clientX, e.clientY);
    if (prevAngleRef.current !== null) {
      let delta = currentAngle - prevAngleRef.current;
      // Handle 360 wrap
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;

      // 360 deg = 60 mins of drag sensitivity
      const minuteDelta = (delta / 360) * 60;
      setMinutes((prev) => {
        const nextRaw = Math.max(5, Math.min(720, prev + minuteDelta));
        const snapped = Math.round(nextRaw / 5) * 5;
        setManualInput(String(snapped));
        return snapped;
      });
    }
    prevAngleRef.current = currentAngle;
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
    prevAngleRef.current = null;
  };

  const handlePresetClick = (presetMins: number) => {
    setMinutes(presetMins);
    setManualInput(String(presetMins));
  };

  const handleManualChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setManualInput(e.target.value);
    const num = parseInt(e.target.value, 10);
    if (!isNaN(num) && num > 0) {
      setMinutes(Math.max(1, Math.min(720, num)));
    }
  };

  const handleSave = () => {
    onSave(minutes);
    onClose();
  };

  if (!isOpen) return null;

  const hours = Math.floor(minutes / 60);
  const remainingMins = minutes % 60;
  const pomodoroUnits = (minutes / 25).toFixed(1);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 surface-tint animate-in fade-in duration-200">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="duration-dial-title"
        className="app-popup-surface relative w-full max-w-sm rounded-3xl border border-border/80 bg-card p-6 shadow-2xl space-y-5"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border/50">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-amber-500/15 text-amber-500">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h2 id="duration-dial-title" className="text-base font-bold text-foreground">
                Set Estimated Duration
              </h2>
              <p className="text-xs text-muted-foreground">
                Rotate dial or tap presets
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
              ref={dialRef}
              width={size}
              height={size}
              className="cursor-grab active:cursor-grabbing touch-none"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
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
            {PRESETS.map((p) => {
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
              max="720"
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
      </div>
    </div>
  );
}
