import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useNotificationPermission } from '@/hooks/useNotificationPermission';
import { sendAppNotification } from '@/lib/platform/notifications';

export function NotificationPermissionStatus() {
  const { permission, requestPermission } = useNotificationPermission();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const messages = {
    granted: 'System notification permission is granted. Your notification toggles and quiet hours still control scheduled alerts.',
    default: 'System notification permission has not been granted yet.',
    denied: 'Notifications are blocked. Allow this app in your browser or operating system notification settings.',
    unsupported: 'System notification permission is unavailable in this runtime. In-app reminders can still appear.',
  };
  return <div className="space-y-2 border-b border-border/60 py-4">
    <p className="text-xs font-semibold">Notification delivery</p>
    <p className="text-[11px] text-muted-foreground">{permission ? messages[permission] : 'Checking notification permission…'}</p>
    <div className="flex flex-wrap gap-2">
      {permission === 'default' && <Button size="sm" variant="outline" disabled={busy} onClick={async () => {
        setBusy(true); setResult('');
        try { if (!await requestPermission()) setResult('Permission was not granted. You can allow notifications in browser or system settings.'); }
        catch { setResult('Could not request permission. Check browser or system notification settings.'); }
        finally { setBusy(false); }
      }}>Allow notifications</Button>}
      <Button size="sm" variant="outline" disabled={busy || permission !== 'granted'} onClick={async () => {
        setBusy(true); setResult('');
        try {
          const sent = await sendAppNotification({ title: 'karmyatra. notification test', body: 'System notification delivery is working.', id: 'delivery-test', route: '/settings?category=notificationsSound' });
          setResult(sent ? 'Notification submitted. If no banner appeared, check system Do Not Disturb and this app’s notification settings.' : 'The notification could not be sent. Check browser or system notification permissions.');
        } finally { setBusy(false); }
      }}>Send test notification</Button>
    </div>
    {result && <p role="status" className="text-[11px] text-muted-foreground">{result}</p>}
  </div>;
}
