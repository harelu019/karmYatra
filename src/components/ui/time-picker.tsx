import * as React from 'react';
import { Clock } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface TimePickerFieldProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  timeFormat?: '12h' | '24h';
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}

function parseClock(value: string): { hour: number; minute: number } {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) return { hour: 7, minute: 0 };
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function toClockString(hour: number, minute: number): string {
  const clampedH = Math.max(0, Math.min(23, Math.trunc(hour)));
  const clampedM = Math.max(0, Math.min(59, Math.trunc(minute)));
  return `${String(clampedH).padStart(2, '0')}:${String(clampedM).padStart(2, '0')}`;
}

function formatClockDisplay(value: string, timeFormat: '12h' | '24h'): string {
  const { hour, minute } = parseClock(value);
  if (timeFormat === '24h') return toClockString(hour, minute);
  const period = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${period}`;
}

function parseFlexibleTimeInput(raw: string): string | null {
  const text = raw.trim().toUpperCase();
  if (!text) return null;
  const match = /^(\d{1,2})(?::(\d{1,2}))?\s*(AM|PM)?$/.exec(text);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = match[2] !== undefined ? Number(match[2]) : 0;
  const meridiem = match[3];
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute < 0 || minute > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    if (meridiem === 'AM') hour = hour === 12 ? 0 : hour;
    else hour = hour === 12 ? 12 : hour + 12;
  } else if (hour < 0 || hour > 23) {
    return null;
  }
  return toClockString(hour, minute);
}

const MINUTE_STEPS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

export function TimePickerField({
  id,
  value,
  onChange,
  timeFormat = '12h',
  ariaLabel,
  disabled,
  className,
}: TimePickerFieldProps) {
  const [open, setOpen] = React.useState(false);
  const { hour, minute } = parseClock(value);
  const [draftText, setDraftText] = React.useState(() => formatClockDisplay(value, timeFormat));

  React.useEffect(() => {
    setDraftText(formatClockDisplay(value, timeFormat));
  }, [value, timeFormat, open]);

  const isPm = hour >= 12;
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;

  const commitDraft = () => {
    const parsed = parseFlexibleTimeInput(draftText);
    if (parsed) {
      if (parsed !== value) onChange(parsed);
      setDraftText(formatClockDisplay(parsed, timeFormat));
    } else {
      setDraftText(formatClockDisplay(value, timeFormat));
    }
  };

  const selectHour = (selected: number) => {
    const nextHour24 =
      timeFormat === '24h'
        ? selected
        : isPm
          ? (selected === 12 ? 12 : selected + 12)
          : (selected === 12 ? 0 : selected);
    const next = toClockString(nextHour24, minute);
    if (next !== value) onChange(next);
  };

  const selectMinute = (nextMinute: number) => {
    const next = toClockString(hour, nextMinute);
    if (next !== value) onChange(next);
  };

  const togglePeriod = (nextPm: boolean) => {
    if (nextPm === isPm) return;
    const nextHour = nextPm ? (hour % 12) + 12 : hour % 12;
    const next = toClockString(nextHour, minute);
    if (next !== value) onChange(next);
  };

  const hourChoices = timeFormat === '24h'
    ? Array.from({ length: 24 }, (_, idx) => idx)
    : [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          disabled={disabled}
          aria-label={ariaLabel}
          className={cn(
            'app-control inline-flex h-9 items-center gap-2 px-3 text-xs font-mono font-medium tabular-nums text-foreground transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
            className,
          )}
        >
          <Clock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>{formatClockDisplay(value, timeFormat)}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-3 space-y-3">
        <div className="flex items-center gap-2">
          <Input
            type="text"
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onBlur={commitDraft}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitDraft();
                setOpen(false);
              }
            }}
            aria-label={ariaLabel ? `${ariaLabel} manual time entry` : 'Enter time'}
            placeholder={timeFormat === '24h' ? 'HH:MM' : 'h:mm AM'}
            className="h-8 text-xs font-mono tabular-nums"
          />
          {timeFormat === '12h' && (
            <div className="inline-flex shrink-0 rounded-[var(--app-radius-control)] border border-border/70 bg-muted/40 p-0.5" role="group" aria-label="AM or PM">
              {(['AM', 'PM'] as const).map((period) => {
                const active = (period === 'PM') === isPm;
                return (
                  <button
                    key={period}
                    type="button"
                    aria-pressed={active}
                    onClick={() => togglePeriod(period === 'PM')}
                    className={cn(
                      'rounded-[calc(var(--app-radius-control)-2px)] px-2 py-1 text-[11px] font-semibold transition-colors',
                      active
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {period}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <span className="block px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Hour
            </span>
            <div className="grid max-h-40 grid-cols-3 gap-1 overflow-y-auto overscroll-contain pr-0.5">
              {hourChoices.map((choice) => {
                const active = timeFormat === '24h' ? choice === hour : choice === hour12;
                return (
                  <button
                    key={choice}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectHour(choice)}
                    className={cn(
                      'rounded-lg py-1.5 text-center font-mono text-xs tabular-nums transition-colors',
                      active
                        ? 'bg-primary font-semibold text-primary-foreground'
                        : 'text-foreground hover:bg-muted/70',
                    )}
                  >
                    {timeFormat === '24h' ? String(choice).padStart(2, '0') : choice}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            <span className="block px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Minute
            </span>
            <div className="grid max-h-40 grid-cols-3 gap-1 overflow-y-auto overscroll-contain pr-0.5">
              {MINUTE_STEPS.map((step) => {
                const active = minute === step;
                return (
                  <button
                    key={step}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectMinute(step)}
                    className={cn(
                      'rounded-lg py-1.5 text-center font-mono text-xs tabular-nums transition-colors',
                      active
                        ? 'bg-primary font-semibold text-primary-foreground'
                        : 'text-foreground hover:bg-muted/70',
                    )}
                  >
                    {String(step).padStart(2, '0')}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
