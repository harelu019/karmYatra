import { useState } from 'react';
import { webAlertAudio } from '@/lib/alerts/web/audio';
import { invoke } from '@tauri-apps/api/core';
import { isDesktopApp } from '@/lib/platform/runtime';
import { Button } from '@/components/ui/button';
import { useSettings } from '@/context/SettingsContext';
import { toast } from '@/lib/toast';
import { CalendarReminderSources } from '@/components/alerts/CalendarReminderSources';
import { AlertTest } from '@/components/alerts/AlertTest';
import { AlertControl } from '@/components/alerts/AlertControl';
import { NotificationPermissionStatus } from './NotificationPermissionStatus';
import type { AlertCategory } from '@/lib/alerts/policy';

const categories: [AlertCategory, string][] = [
  ['focus', 'Focus target'], ['cycleBreak', 'Cycle break ends'], ['breakCountdown', 'Break countdown'],
  ['breakReminder', 'Break count-up reminder'], ['flow', 'Flow milestones'], ['task', 'Scheduled tasks'],
  ['calendar', 'Calendar'], ['routine', 'Routines'], ['maintenance', 'Maintenance'],
];
export function AudioAlertsSettings() {
  const {settings,updateSetting} = useSettings();
  const [audioMessage, setAudioMessage] = useState('');
  return <div className="space-y-4 py-4">
    <NotificationPermissionStatus />
    {!isDesktopApp() && <section className="space-y-2 text-xs">
      <h3 className="text-sm font-semibold">Browser alert sound</h3>
      <p className="text-muted-foreground">Enable sound in this tab, then test an alert to check your output device.</p>
      <Button size="sm" variant="outline" onClick={async () => {
        setAudioMessage(await webAlertAudio.activate() ? 'Audio is ready in this tab.' : 'Audio is blocked. Check this site’s sound permission and try again.');
      }}>Enable sound</Button>
      {audioMessage && <p role="status">{audioMessage}</p>}
    </section>}
    <AlertTest />
    <section className="space-y-2"><h3 className="text-sm font-semibold">Alert categories</h3>
      <p className="text-xs text-muted-foreground">Choose how each kind of alert behaves. Existing Break session choices also apply.</p>
      {categories.map(([category, label]) => <AlertControl key={category} category={category} label={label} />)}
    </section>
    <CalendarReminderSources />
    {isDesktopApp() && <details className="rounded-xl border border-border/60 p-3 text-sm">
      <summary className="cursor-pointer font-semibold">Desktop background delivery</summary>
      <label className="mt-3 flex items-center gap-2"><input type="checkbox" checked={settings.closeToTray} onChange={e => void updateSetting('closeToTray', e.target.checked)} />Keep reminders running when I close the main window</label>
      <p className="my-2 text-xs text-muted-foreground">Reopen karmyatra. from the launcher or taskbar. Quit ends desktop reminders until you reopen it.</p>
      <Button size="sm" variant="outline" onClick={() => void invoke('quit_desktop_app').catch(() => toast.error('Could not quit karmyatra.'))}>Quit karmyatra.</Button>
    </details>}
    {!isDesktopApp() && <p className="text-xs text-muted-foreground">Keep karmyatra. open for browser reminders. A sleeping computer or suspended tab can delay them.</p>}
    <p className="text-xs text-muted-foreground">Quiet hours and pause settings below apply regardless of whether the app is visible. System notification sounds are controlled by your operating system.</p>
  </div>;
}
