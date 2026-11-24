import { createElement, useEffect, useRef } from 'react';
import { Wifi, WifiOff } from 'lucide-react';
import { toast } from '@/lib/toast';
import { useOnlineStatus } from './useOnlineStatus';

export function useWorkspaceConnectionNotice(
  isLocalWorkspace: boolean,
  { isOfflineSession = false }: { isOfflineSession?: boolean } = {},
) {
  const { isOnline } = useOnlineStatus();
  const previous = useRef<{ isOnline: boolean; isLocalWorkspace: boolean } | null>(null);

  useEffect(() => {
    const last = previous.current;
    if (last?.isOnline === isOnline && last.isLocalWorkspace === isLocalWorkspace) return;
    previous.current = { isOnline, isLocalWorkspace };
    const title = isOnline ? (last && !last.isOnline ? 'Back online' : 'Online') : 'Working offline';
    const description = isLocalWorkspace
      ? 'Your workspace is saved on this device.'
      : !isOnline
        ? 'Edits stay on this device until your account can sync.'
        : isOfflineSession
          ? 'Your workspace can sync once your account reconnects.'
          : 'Cloud sync is available for your workspace.';
    toast(title, {
      id: 'workspace-connection-status',
      description,
      icon: createElement(isOnline ? Wifi : WifiOff, {
        className: isOnline ? 'h-4 w-4 text-emerald-500' : 'h-4 w-4 text-amber-500',
        'aria-hidden': true,
      }),
      duration: 4000,
    });
  }, [isOnline, isLocalWorkspace, isOfflineSession]);
}
