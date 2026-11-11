import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { parseLocalDateId, toLocalDateId } from '@/utils/localDate';
import { Button } from './button';
import { Calendar } from './calendar';
import { DateField } from './date-field';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

export function DateJump({ date, onSelect, label = 'Choose date' }: {
  date: Date; onSelect: (date: Date) => void; label?: string;
}) {
  const [open, setOpen] = useState(false);
  const year = date.getFullYear();
  const choose = (next: Date | undefined) => {
    if (!next) return;
    onSelect(next);
    setOpen(false);
  };

  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <Button type="button" variant="outline" size="sm" className="h-10 bg-card/70" aria-label={'Choose date, ' + label}>
        <CalendarDays aria-hidden="true" />{label}
      </Button>
    </PopoverTrigger>
    <PopoverContent align="end" sideOffset={8} aria-label="Choose date"
      className="workspace-calendar-popover w-auto overflow-y-auto rounded-xl p-2 motion-reduce:animate-none"
      onOpenAutoFocus={(event) => event.preventDefault()}>
      <Calendar mode="single" required autoFocus weekStartsOn={1} selected={date} defaultMonth={date}
        captionLayout="dropdown" startMonth={new Date(Math.min(year, 1900), 0)}
        endMonth={new Date(Math.max(year, 2100), 11)} onSelect={choose} />
      <form className="mt-1 flex items-center gap-1.5 border-t border-border/60 px-1 pt-2" onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        choose(parseLocalDateId(String(fields.get('date') ?? '')) ?? undefined);
      }}>
        <DateField name="date" aria-label="Type a date" showCalendarButton={false} required value={toLocalDateId(date)}
          className="min-w-0 py-1.5 text-xs" />
        <Button type="submit" size="sm" variant="secondary">Go</Button>
      </form>
    </PopoverContent>
  </Popover>;
}
