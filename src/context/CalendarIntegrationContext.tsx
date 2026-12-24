import * as React from 'react';
import { useCalendarEvents } from '@/hooks/useCalendarEvents';
import { useGoogleCalendarSync } from '@/hooks/useGoogleCalendarSync';

type CalendarIntegrationValue = {
  calendar: ReturnType<typeof useCalendarEvents>;
  googleCalendar: ReturnType<typeof useGoogleCalendarSync>;
};

const CalendarIntegrationContext = React.createContext<CalendarIntegrationValue | null>(null);

export function CalendarIntegrationProvider({ children }: { children: React.ReactNode }) {
  const calendar = useCalendarEvents();
  const googleCalendar = useGoogleCalendarSync(calendar);
  const value = React.useMemo(() => ({ calendar, googleCalendar }), [calendar, googleCalendar]);
  return <CalendarIntegrationContext.Provider value={value}>{children}</CalendarIntegrationContext.Provider>;
}

export function useCalendarIntegration() {
  const value = React.useContext(CalendarIntegrationContext);
  if (!value) throw new Error('useCalendarIntegration must be used inside CalendarIntegrationProvider');
  return value;
}
