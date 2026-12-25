import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '@/lib/toast';
import { getStartupProgress } from '@/lib/loadingCoordinator';
import { startBackgroundActivity } from '@/lib/backgroundActivities';
import type { useCalendarEvents } from '@/hooks/useCalendarEvents';
import {
  GOOGLE_CALENDAR_SYNC_INTERVALS,
  normalizeGoogleCalendarSyncInterval,
  type GoogleCalendarSyncIntervalMinutes,
} from '@/utils/googleCalendar';

const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events.owned.readonly';

type SyncStatus = 'idle' | 'syncing' | 'connected' | 'offline' | 'needs-reconnect' | 'error';
type GoogleCalendarSyncFrequency = GoogleCalendarSyncIntervalMinutes;
type CalendarActions = Pick<ReturnType<typeof useCalendarEvents>,
  'googleCalendarConnection' | 'getGoogleCalendarCacheState' | 'saveGoogleCalendarSyncInterval' | 'removeGoogleCalendarConnection' | 'applyGoogleCalendarSync'>;

export function useGoogleCalendarSync(calendar: CalendarActions) {
  const { googleCalendarConnection, getGoogleCalendarCacheState, saveGoogleCalendarSyncInterval, removeGoogleCalendarConnection, applyGoogleCalendarSync } = calendar;
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [status, setStatus] = useState<SyncStatus>('idle');
  const [lastError, setLastError] = useState('');
  const isSyncing = useRef(false);
  const consecutiveFailures = useRef(0);
  const operation = useRef(0);
  const tokenEmail = useRef<string | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => { operation.current++; request.current?.abort(); }, []);

  const syncWithToken = useCallback(async (token: string, expectedEmail?: string) => {
    if (isSyncing.current) return false;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setStatus('offline');
      return false;
    }
    isSyncing.current = true;
    const ticket = ++operation.current;
    const controller = new AbortController();
    request.current = controller;
    setStatus('syncing');
    setLastError('');
    const activity = startBackgroundActivity({ title: 'Google Calendar sync', detail: 'Checking for calendar changes.', workspaceKey: getStartupProgress().workspaceKey });
    try {
      const [{ fetchGoogleCalendarChanges, googleCalendarAccountForSync, googleCalendarSourceId }, currentCache] = await Promise.all([
        import('@/utils/googleCalendar'),
        getGoogleCalendarCacheState(),
      ]);
      const currentConnection = currentCache.connection;
      const accountEmail = googleCalendarAccountForSync(currentConnection?.accountEmail, tokenEmail.current, expectedEmail);
      const sourceId = googleCalendarSourceId(accountEmail);
      const sameAccount = currentConnection?.accountEmail.trim().toLowerCase() === accountEmail.trim().toLowerCase();
      const syncToken = sameAccount && currentConnection?.availabilityVersion === 1 ? currentConnection.syncToken : undefined;
      activity.update({ detail: 'Fetching calendar changes.' });
      let result = await fetchGoogleCalendarChanges({
        accessToken: token, signal: controller.signal,
        sourceCalendarId: sourceId,
        sourceCalendarName: `Google Calendar · ${accountEmail}`,
        syncToken,
      });
      let fullSync = !syncToken;
      if ('invalidSyncToken' in result) {
        activity.update({ detail: 'Refreshing the calendar snapshot.' });
        result = await fetchGoogleCalendarChanges({
          accessToken: token, signal: controller.signal,
          sourceCalendarId: sourceId,
          sourceCalendarName: `Google Calendar · ${accountEmail}`,
        });
        fullSync = true;
      }
      if ('invalidSyncToken' in result) throw new Error('Google Calendar needs a fresh sync. Try again.');

      if (ticket !== operation.current || controller.signal.aborted) { activity.cancel(); return false; }
      const now = new Date().toISOString();
      activity.update({ detail: `Saving ${result.events.length.toLocaleString()} changes on this device.` });
      // Events and the checkpoint commit together. A stale response cannot undo a disconnect or another window's newer sync.
      const applied = await applyGoogleCalendarSync(sourceId, result.events, result.tombstones, fullSync, {
        accountEmail, sourceCalendarId: sourceId, syncToken: result.nextSyncToken, availabilityVersion: 1,
        connectedAt: sameAccount ? currentConnection?.connectedAt ?? now : now,
        lastSyncedAt: now,
        autoSyncIntervalMinutes: currentConnection?.autoSyncIntervalMinutes ?? 5,
      }, currentCache.revision, progress => {
        activity.update({ detail: 'Saving calendar changes on this device.', progress: progress.total ? { current: progress.current, total: progress.total, unit: 'events' } : undefined });
      });
      if (ticket !== operation.current) { activity.cancel(); return false; }
      consecutiveFailures.current = 0;
      setStatus('connected');
      activity.complete(`${applied.addedOrUpdated.toLocaleString()} calendar changes saved on this device.`);
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('karmyatra:sync-recovered'));
      return applied;
    } catch (error) {
      if (ticket !== operation.current || controller.signal.aborted) { activity.cancel(); return false; }
      const message = error instanceof Error ? error.message : 'Google Calendar could not be synced.';
      setLastError(message);
      activity.fail(message);
      const needsReconnect = /access expired|declined|reconnect/i.test(message);
      setStatus(needsReconnect ? 'needs-reconnect' : 'error');
      consecutiveFailures.current += 1;
      if ((needsReconnect || consecutiveFailures.current >= 3) && typeof window !== 'undefined' && navigator.onLine) {
        window.dispatchEvent(new CustomEvent('karmyatra:sync-attention', { detail: { needsReconnect } }));
      }
      throw error;
    } finally {
      if (ticket === operation.current) { isSyncing.current = false; request.current = null; }
    }
  }, [applyGoogleCalendarSync, getGoogleCalendarCacheState]);

  const connectAndSync = useCallback(async () => {
    if (isSyncing.current) return false;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setStatus('offline');
      toast.warning('Google Calendar sync needs an internet connection. Cached events remain available offline.');
      return false;
    }
    const connectTicket = operation.current;
    setStatus('syncing');
    setLastError('');
    const [{ GoogleAuthProvider, inMemoryPersistence, setPersistence, signOut }, { calendarOAuthAuth }, { authenticateGoogle }] = await Promise.all([
      import('firebase/auth'),
      import('@/lib/firebase'),
      import('@/lib/platform/googleAuth'),
    ]);
    const provider = new GoogleAuthProvider();
    provider.addScope(GOOGLE_CALENDAR_SCOPE);
    provider.setCustomParameters({ prompt: 'consent select_account' });
    try {
      // A separate in-memory Auth instance avoids auth/user-mismatch and keeps
      // Calendar account selection independent from the karmyatra. login.
      await setPersistence(calendarOAuthAuth, inMemoryPersistence);
      const credentialResult = await authenticateGoogle(calendarOAuthAuth, provider, true);
      const token = credentialResult.accessToken;
      if (!token) throw new Error('Google did not return Calendar access. Try connecting again.');
      const email = credentialResult.user.email;
      if (!email) throw new Error('Google did not provide an account email. Try connecting again.');
      if (connectTicket !== operation.current) return false;
      const applied = await syncWithToken(token, email);
      if (!applied) return false;
      tokenEmail.current = email;
      setAccessToken(token);
      toast.success(`Google Calendar connected${applied ? ` · ${applied.addedOrUpdated} event${applied.addedOrUpdated === 1 ? '' : 's'} synced` : ''}`);
      return true;
    } catch (error) {
      if (connectTicket !== operation.current) return false;
      const code = (error as { code?: string })?.code;
      const pendingCredential = typeof code === 'string'
        ? GoogleAuthProvider.credentialFromError(error as Parameters<typeof GoogleAuthProvider.credentialFromError>[0])
        : null;
      const pendingEmail = (error as { customData?: { email?: string } })?.customData?.email;
      let finalError: unknown = error;
      if (pendingCredential?.accessToken && pendingEmail && connectTicket === operation.current) {
        try {
          // Firebase may reject an OAuth identity because of a karmyatra. account
          // collision even though the Google Calendar grant itself is valid.
          // Use the returned Google token directly; do not link or switch users.
          const applied = await syncWithToken(pendingCredential.accessToken, pendingEmail);
          if (!applied) return false;
          tokenEmail.current = pendingEmail;
          setAccessToken(pendingCredential.accessToken);
          toast.success(`Google Calendar connected${applied ? ` · ${applied.addedOrUpdated} event${applied.addedOrUpdated === 1 ? '' : 's'} synced` : ''}`);
          return true;
        } catch (recoveryError) {
          finalError = recoveryError;
        }
      }
      const authMessages: Record<string, string> = {
        'auth/unauthorized-domain': 'Firebase Auth rejected this app domain. Add it to the project’s authorized domains, then reconnect Google Calendar.',
        'auth/operation-not-allowed': 'Google sign-in is disabled for this Firebase project. Enable the Google provider, then reconnect.',
        'auth/popup-blocked': 'The Google sign-in window was blocked. Allow popups for this app and try again.',
        'auth/network-request-failed': 'Could not reach Firebase Auth. Check your connection and try again.',
        'auth/credential-already-in-use': 'Firebase could not use this Google identity for Calendar. Your karmyatra. sign-in was left unchanged; choose the Google account you want to sync and try again.',
        'auth/account-exists-with-different-credential': 'Firebase could not use this Google identity for Calendar. Your karmyatra. sign-in was left unchanged; choose the Google account you want to sync and try again.',
        'auth/user-mismatch': 'Google could not confirm the selected Calendar account. Your karmyatra. sign-in was left unchanged; choose the Google account you want to sync and try again.',
        'auth/popup-closed-by-user': 'The Google Calendar sign-in window was closed before linking completed.',
      };
      const message = (code && authMessages[code]) || (finalError instanceof Error ? finalError.message : 'Google Calendar could not be connected.');
      setLastError(message);
      setStatus(/access expired|declined|reconnect/i.test(message) ? 'needs-reconnect' : 'error');
      toast.error(message);
      return false;
    } finally {
      // The short-lived OAuth identity and token are never persisted by Firebase.
      if (calendarOAuthAuth.currentUser) {
        try { await signOut(calendarOAuthAuth); } catch { /* The main workspace auth remains separate. */ }
      }
    }
  }, [syncWithToken]);

  const syncNow = useCallback(async () => {
    if (!accessToken || status === 'needs-reconnect') return connectAndSync();
    try {
      const result = await syncWithToken(accessToken);
      if (result) toast.success(`${result.addedOrUpdated} Google Calendar event${result.addedOrUpdated === 1 ? '' : 's'} updated`);
      return true;
    } catch {
      return false;
    }
  }, [accessToken, connectAndSync, status, syncWithToken]);

  const disconnect = useCallback(async () => {
    operation.current++; request.current?.abort(); request.current = null; isSyncing.current = false;
    tokenEmail.current = null;
    setAccessToken(null);
    await removeGoogleCalendarConnection();
    setStatus('idle');
    setLastError('');
    toast.success('Google Calendar disconnected and its cached events removed');
  }, [removeGoogleCalendarConnection]);

  const setAutoSyncIntervalMinutes = useCallback(async (minutes: number) => {
    if (!GOOGLE_CALENDAR_SYNC_INTERVALS.includes(minutes as GoogleCalendarSyncFrequency)) {
      throw new Error('Choose one of the available sync frequencies.');
    }
    if (!googleCalendarConnection) throw new Error('Connect Google Calendar before changing its sync frequency.');
    await saveGoogleCalendarSyncInterval(minutes as GoogleCalendarSyncFrequency);
  }, [googleCalendarConnection, saveGoogleCalendarSyncInterval]);

  useEffect(() => {
    if (!accessToken || !googleCalendarConnection) return;
    const intervalMinutes = normalizeGoogleCalendarSyncInterval(googleCalendarConnection.autoSyncIntervalMinutes);
    if (intervalMinutes === 0) return;
    const intervalMs = intervalMinutes * 60 * 1000;
    const syncIfDue = () => {
      if (document.visibilityState === 'hidden' || !navigator.onLine || status === 'needs-reconnect') return;
      const lastSyncedAt = Date.parse(googleCalendarConnection.lastSyncedAt ?? '');
      if (Number.isFinite(lastSyncedAt) && Date.now() - lastSyncedAt < intervalMs) return;
      void syncWithToken(accessToken).catch(() => {});
    };
    const lastSyncedAt = Date.parse(googleCalendarConnection.lastSyncedAt ?? '');
    const firstDelay = Number.isFinite(lastSyncedAt)
      ? Math.max(0, lastSyncedAt + intervalMs - Date.now())
      : 0;
    let interval: number | undefined;
    const firstRun = window.setTimeout(() => {
      syncIfDue();
      interval = window.setInterval(syncIfDue, intervalMs);
    }, firstDelay);
    document.addEventListener('visibilitychange', syncIfDue);
    window.addEventListener('online', syncIfDue);
    return () => {
      window.clearTimeout(firstRun);
      if (interval !== undefined) window.clearInterval(interval);
      document.removeEventListener('visibilitychange', syncIfDue);
      window.removeEventListener('online', syncIfDue);
    };
  }, [accessToken, googleCalendarConnection, status, syncWithToken]);

  useEffect(() => {
    if (googleCalendarConnection && status === 'idle') setStatus(navigator.onLine ? 'needs-reconnect' : 'offline');
  }, [googleCalendarConnection, status]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOffline = () => {
      if (status !== 'idle') setStatus('offline');
    };
    const onOnline = () => {
      setStatus((prev) => {
        if (prev !== 'offline') return prev;
        if (!googleCalendarConnection) return 'idle';
        return accessToken ? 'connected' : 'needs-reconnect';
      });
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [accessToken, googleCalendarConnection, status]);

  return {
    connection: googleCalendarConnection,
    status,
    lastError,
    connectAndSync,
    syncNow,
    disconnect,
    setAutoSyncIntervalMinutes,
  };
}
