import { useState } from 'react';
import { AlertControl } from '@/components/alerts/AlertControl';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useSettings } from '@/context/SettingsContext';
import { useNotificationPermission } from '@/hooks/useNotificationPermission';
import { validChillDuration } from '@/utils/chillTime';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function ChillAlertControl({ immersive = false }: { immersive?: boolean }) {
  const timer = useFocusTimer();
  const { settings } = useSettings();
  const { permission, requestPermission } = useNotificationPermission();
  const breakOptions = timer.chill ?? timer.chillPreferences;
  const category = breakOptions.mode === 'countdown' ? 'breakCountdown' : 'breakReminder';
  const defaults = settings.alertCategoryPolicies?.[category];
  const [draft, setDraft] = useState<string>();
  const reminder = draft ?? (breakOptions.reminderSeconds ? String(breakOptions.reminderSeconds / 60) : '');
  const banner = breakOptions.alertPolicy?.banner ?? defaults?.banner ?? breakOptions.notification;
  return <AlertControl category={category} label={category === 'breakCountdown' ? 'Countdown alert' : 'Break reminder'} immersive={immersive}
    override={breakOptions.alertPolicy} onOverrideChange={alertPolicy => timer.updateChillAlerts({ alertPolicy })}
    fallback={{
      soundMode: breakOptions.chime ? defaults?.soundMode ?? 'chime' : 'silent',
      banner: defaults?.banner ?? breakOptions.notification,
    }}>
    {category === 'breakReminder' && <label className="flex min-h-12 flex-wrap items-center justify-between gap-2 text-sm font-medium">
      {timer.chill ? 'Remind me in' : 'Remind me after'}
      <span className="flex items-center gap-2 text-xs text-muted-foreground"><Input type="number" min={1 / 60} max={1440} step="any" className="w-24"
        placeholder="Off" value={reminder} onBlur={() => setDraft(undefined)} onChange={event => {
          const value = event.target.value;
          setDraft(value);
          const seconds = value === '' ? undefined : Number(value) * 60;
          if (seconds === undefined || validChillDuration(seconds)) timer.updateChillAlerts({ reminderSeconds: seconds });
        }} /> min</span>
    </label>}
    {banner && settings.notificationsEnabled && permission === 'default' && <Button type="button" variant="outline" size="sm" onClick={() => { void requestPermission().catch(() => {}); }}>Allow system notifications</Button>}
    {banner && !settings.notificationsEnabled && <p className="py-1 text-xs text-muted-foreground">System notifications are turned off in Audio &amp; Alerts.</p>}
    {category === 'breakReminder' && !reminder && <p className="py-1 text-xs text-muted-foreground">Set a time to receive a count-up reminder.</p>}
  </AlertControl>;
}
