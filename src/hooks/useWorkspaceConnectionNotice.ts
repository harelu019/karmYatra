import { createElement, useEffect, useRef } from 'react';
import { HardDrive, Wifi, WifiOff } from 'lucide-react';
import { toast } from '@/lib/toast';
import { useOnlineStatus } from './useOnlineStatus';

interface ConnectionNoticeOptions {
  isOfflineSession?: boolean;
}

export function useWorkspaceConnectionNotice(
  isLocalWorkspace: boolean,
  options: ConnectionNoticeOptions = {},
) {
  const { isOnline, justReconnected } = useOnlineStatus();
  const isOfflineSession = Boolean(options.isOfflineSession);
  const prevConnectionRef = useRef<{
    isOnline: boolean;
    isLocalWorkspace: boolean;
    isOfflineSession: boolean;
  } | null>(null);

  useEffect(() => {
    const prev = prevConnectionRef.current;
    prevConnectionRef.current = { isOnline, isLocalWorkspace, isOfflineSession };

    if (isLocalWorkspace) {
      const shownKey = 'karmyatra:on-device-toast-shown';
      let alreadyShown = false;
      try {
        alreadyShown = sessionStorage.getItem(shownKey) === '1';
      } catch {
        // Ignore sessionStorage restrictions
      }
      if (!alreadyShown || (prev && !prev.isLocalWorkspace)) {
        try {
          sessionStorage.setItem(shownKey, '1');
        } catch {
          // Ignore sessionStorage restrictions
        }
        toast('On-device workspace', {
          id: 'workspace-connection-status',
          description: 'Stored only on this device. Export backups to keep another copy.',
          icon: createElement(HardDrive, { className: 'h-4 w-4 text-emerald-500', 'aria-hidden': true }),
          duration: 5000,
        });
      }
      return;
    }

    if (!isOnline) {
      if (!prev || prev.isOnline || prev.isLocalWorkspace) {
        toast.warning(isOfflineSession ? 'Opened offline workspace' : 'Offline mode', {
          id: 'workspace-connection-status',
          description: isOfflineSession
            ? 'Loaded your last workspace from this device. Edits will sync when connected.'
            : 'Working offline. Changes remain safe on this device and sync when online.',
          icon: createElement(WifiOff, { className: 'h-4 w-4 text-amber-500', 'aria-hidden': true }),
          duration: 7000,
        });
      }
      return;
    }

    if ((prev && !prev.isOnline) || justReconnected) {
      toast('Connection restored', {
        id: 'workspace-connection-status',
        description: 'Back online. Queued workspace changes are syncing automatically.',
        icon: createElement(Wifi, { className: 'h-4 w-4 text-emerald-500', 'aria-hidden': true }),
        duration: 4500,
      });
    }
  }, [isOnline, justReconnected, isLocalWorkspace, isOfflineSession]);
}
