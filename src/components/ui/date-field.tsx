import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react';
import { CalendarDays } from 'lucide-react';
import { parseLocalDateId, toLocalDateId } from '@/utils/localDate';
import { cn } from '@/lib/utils';
import { Calendar } from './calendar';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

type DateFieldProps = Omit<ComponentPropsWithoutRef<'input'>, 'type' | 'value' | 'onChange' | 'min' | 'max'> & {
  value?: string;
  min?: string;
  max?: string;
  showCalendarButton?: boolean;
  onChange?: (event: { target: { value: string } }) => void;
  /** For editors that keep invalid drafts visible and validate on an explicit save action. */
  onDraftChange?: (value: string) => void;
};

/** Keep the ISO value and form constraints while the calendar uses the workspace theme. */
export function DateField({ value = '', onChange, onDraftChange, min, max, disabled, readOnly, className, placeholder, showCalendarButton = true, ...props }: DateFieldProps) {
  const [draft, setDraft] = useState(value);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => setDraft(value), [value]);
  const error = (next: string) => {
    if (!next) return '';
    if (!parseLocalDateId(next)) return 'Enter a valid date in YYYY-MM-DD format.';
    if (min && next < min) return 'Choose a date on or after ' + min + '.';
    if (max && next > max) return 'Choose a date on or before ' + max + '.';
    return '';
  };
  useEffect(() => {
    input.current?.setCustomValidity(error(draft));
  }, [draft, min, max]);

  const change = (next: string) => {
    setDraft(next);
    onDraftChange?.(next);
    const message = error(next);
    input.current?.setCustomValidity(message);
    if (!message) onChange?.({ target: { value: next } });
  };
  const selected = parseLocalDateId(draft) ?? parseLocalDateId(value) ?? undefined;
  const month = selected ?? parseLocalDateId(min ?? '') ?? new Date();
  return <span className="relative inline-block max-w-full min-w-0">
    <input {...props} ref={input} type="text" value={draft} disabled={disabled} readOnly={readOnly} maxLength={10}
      placeholder={placeholder ?? 'YYYY-MM-DD'} onChange={(event) => change(event.target.value)}
      className={cn('w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus-visible:outline-ring', className, showCalendarButton && 'pr-10')} />
    {showCalendarButton && <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" disabled={disabled || readOnly} aria-label="Open calendar"
          className="absolute inset-y-0 right-1 grid w-8 place-items-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-ring disabled:opacity-50">
          <CalendarDays aria-hidden="true" className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Choose date" className="workspace-calendar-popover z-[220] w-auto overflow-y-auto rounded-2xl p-1.5 motion-reduce:animate-none"
        onOpenAutoFocus={(event) => event.preventDefault()}>
        <Calendar mode="single" required autoFocus selected={selected} defaultMonth={month}
          disabled={(day) => Boolean(error(toLocalDateId(day)))}
          onSelect={(day) => { if (day) { change(toLocalDateId(day)); setOpen(false); } }} />
      </PopoverContent>
    </Popover>}
  </span>;
}
