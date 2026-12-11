import { useCallback, useEffect, useState } from 'react';
import { getAppNotificationPermission, requestAppNotificationPermission } from '@/lib/platform/notifications';
import type { AppNotificationPermission } from '@/utils/taskReminders';

/** Refresh when browser/site permissions change, without polling or prompting on mount. */
export function useNotificationPermission(active = true) {
  const [permission, setPermission] = useState<AppNotificationPermission | null>(null);
  useEffect(() => {
    if (!active) return;
    let disposed = false;
    let status: PermissionStatus | undefined;
    const refresh = () => { void getAppNotificationPermission().then(value => { if (!disposed) setPermission(value); }); };
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    if (navigator.permissions?.query) {
      void navigator.permissions.query({ name: 'notifications' as PermissionName }).then(value => {
        if (disposed) return;
        status = value;
        status.addEventListener('change', refresh);
      }).catch(() => {});
    }
    return () => {
      disposed = true;
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      status?.removeEventListener('change', refresh);
    };
  }, [active]);
  const requestPermission = useCallback(async () => {
    try { return await requestAppNotificationPermission(); }
    finally { setPermission(await getAppNotificationPermission()); }
  }, []);
  return { permission, requestPermission };
}
