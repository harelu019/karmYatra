import { createElement, useEffect, useRef } from 'react';
import { Wifi, WifiOff } from 'lucide-react';
import { toast } from '@/lib/toast';
import { useOnlineStatus } from './useOnlineStatus';

export function useWorkspaceConnectionNotice(isLocalWorkspace: boolean) {
  const { isOnline, justReconnected } = useOnlineStatus();
  const prevConnectionRef = useRef<{ isOnline: boolean; isLocalWorkspace: boolean } | null>(null);

  useEffect(() => {
    const prev = prevConnectionRef.current;
    prevConnectionRef.current = { isOnline, isLocalWorkspace };
    if (isLocalWorkspace) {
      const shownKey = 'karmyatra:on-device-toast-shown';
      let alreadyShown = false;
      try { alreadyShown = sessionStorage.getItem(shownKey) === '1'; } catch {}
      if (!alreadyShown || (prev && !prev.isLocalWorkspace)) {
        try { sessionStorage.setItem(shownKey, '1'); } catch {}
        toast('On-device workspace', {
          id: 'workspace-connection-status',
          description: 'Stored only on this device. Export backups to keep another copy.',
          icon: createElement(WifiOff, { className: 'h-4 w-4 text-amber-500', 'aria-hidden': true }),
          duration: 5000,
        });
      }
      return;
    }
    if (!isOnline) {
      if (!prev || prev.isOnline || prev.isLocalWorkspace) {
        toast.warning('Offline Mode', {
          id: 'workspace-connection-status',
          description: 'Working offline. Changes will sync when the connection is restored.',
          icon: createElement(WifiOff, { className: 'h-4 w-4 text-amber-500', 'aria-hidden': true }),
          duration: 8000,
        });
      }
      return;
    }
    if ((prev && !prev.isOnline) || justReconnected) {
      toast('Connection restored', {
        id: 'workspace-connection-status',
        description: 'Back online. Your workspace changes will sync automatically.',
        icon: createElement(Wifi, { className: 'h-4 w-4 text-emerald-500', 'aria-hidden': true }),
        duration: 4000,
      });
    }
  }, [isOnline, justReconnected, isLocalWorkspace]);

}
