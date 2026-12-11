import { DateField } from '@/components/ui/date-field';
import { useId, useState } from 'react';
import { Calendar } from '@/components/ui/calendar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { parseLocalDateId, toLocalDateId } from '@/utils/localDate';
import { shiftTaskDate } from '@/utils/taskLists';

interface TaskDateOptionsProps {
  todayId: string;
  initialDateId: string;
  allowUnscheduled?: boolean;
  disabled?: boolean;
  calendarInitiallyOpen?: boolean;
  calendarOnly?: boolean;
  submitLabel?: string;
  onSelect: (dateId: string) => void;
}

export function TaskDateOptions({ todayId, initialDateId, allowUnscheduled = false, disabled, calendarInitiallyOpen = false, calendarOnly = false, submitLabel = 'Apply date', onSelect }: TaskDateOptionsProps) {
  const inputId = useId();
  const [value, setValue] = useState(initialDateId);
  const [month, setMonth] = useState(() => parseLocalDateId(initialDateId) ?? parseLocalDateId(todayId) ?? new Date());
  const [showCalendar, setShowCalendar] = useState(calendarOnly || calendarInitiallyOpen);
  const isUnscheduled = allowUnscheduled && value === 'inbox';
  const selected = isUnscheduled ? null : parseLocalDateId(value);
  const isValidSelection = isUnscheduled || Boolean(selected);
  const tomorrow = shiftTaskDate(todayId, 1);

  function pickDate(dateId: string) {
    setValue(dateId);
    const date = parseLocalDateId(dateId);
    if (date) setMonth(date);
  }

  return (
    <form className="space-y-3" onSubmit={(event) => {
      event.preventDefault();
      if (isValidSelection && !disabled) onSelect(value);
    }}>
      {!calendarOnly && <div className="flex flex-wrap gap-2">
        <Button type="button" variant={value === todayId ? 'secondary' : 'outline'} size="sm" disabled={disabled} onClick={() => pickDate(todayId)}>Today</Button>
        <Button type="button" variant={value === tomorrow ? 'secondary' : 'outline'} size="sm" disabled={disabled || !tomorrow} onClick={() => pickDate(tomorrow)}>Tomorrow</Button>
        {allowUnscheduled && (
          <Button type="button" variant={isUnscheduled ? 'secondary' : 'outline'} size="sm" disabled={disabled} onClick={() => setValue('inbox')}>Plan later</Button>
        )}
        <Button type="button" variant="ghost" size="sm" aria-expanded={showCalendar} disabled={disabled} onClick={() => setShowCalendar((open) => !open)}>Calendar</Button>
      </div>}
      {showCalendar && <Calendar
        mode="single"
        month={month}
        onMonthChange={setMonth}
        selected={selected ?? undefined}
        onSelect={(date) => { if (date && !disabled) pickDate(toLocalDateId(date)); }}
        disabled={disabled}
        className="mx-auto"
      />}
      {!calendarOnly && !isUnscheduled && <div className="space-y-1.5">
        <Label htmlFor={inputId}>Date</Label>
        <DateField id={inputId} showCalendarButton={false} required value={value} max="9999-12-31" onChange={(event) => pickDate(event.target.value)} disabled={disabled} />
      </div>}
      <Button type="submit" className="w-full" disabled={disabled || !isValidSelection}>{isUnscheduled ? 'Save as unscheduled' : submitLabel}</Button>
    </form>
  );
}
