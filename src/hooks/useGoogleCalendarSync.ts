import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  linkWithPopup,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { auth } from '@/lib/firebase';
import type { useCalendarEvents } from '@/hooks/useCalendarEvents';
import { fetchGoogleCalendarChanges, googleCalendarSourceId } from '@/utils/googleCalendar';

const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events.owned.readonly';
const AUTO_SYNC_INTERVAL_MS = 5 * 60 * 1000;

type SyncStatus = 'idle' | 'syncing' | 'connected' | 'offline' | 'needs-reconnect' | 'error';
type CalendarActions = Pick<ReturnType<typeof useCalendarEvents>,
  'googleCalendarConnection' | 'saveGoogleCalendarConnection' | 'removeGoogleCalendarConnection' | 'applyGoogleCalendarSync'>;

export function useGoogleCalendarSync(calendar: CalendarActions) {
  const { isLocalWorkspace } = useAuth();
  const { googleCalendarConnection, saveGoogleCalendarConnection, removeGoogleCalendarConnection, applyGoogleCalendarSync } = calendar;
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [status, setStatus] = useState<SyncStatus>('idle');
  const [lastError, setLastError] = useState('');
  const isSyncing = useRef(false);
  const consecutiveFailures = useRef(0);

  const syncWithToken = useCallback(async (token: string, expectedEmail?: string) => {
    if (isSyncing.current) return false;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setStatus('offline');
      return false;
    }
    isSyncing.current = true;
    setStatus('syncing');
    setLastError('');
    try {
      const currentConnection = googleCalendarConnection;
      const accountEmail = expectedEmail || currentConnection?.accountEmail;
      if (!accountEmail) throw new Error('Connect a Google account before syncing.');
      const sourceId = googleCalendarSourceId(accountEmail);
      const sameAccount = currentConnection?.accountEmail.trim().toLowerCase() === accountEmail.trim().toLowerCase();
      if (currentConnection?.sourceCalendarId && !sameAccount) {
        // Replacing the linked Google account also replaces the old primary-calendar snapshot.
        await removeGoogleCalendarConnection();
      }
      const syncToken = sameAccount ? currentConnection?.syncToken : undefined;
      let result = await fetchGoogleCalendarChanges({
        accessToken: token,
        sourceCalendarId: sourceId,
        sourceCalendarName: `Google Calendar · ${accountEmail}`,
        syncToken,
      });
      let fullSync = !syncToken;
      if ('invalidSyncToken' in result) {
        result = await fetchGoogleCalendarChanges({
          accessToken: token,
          sourceCalendarId: sourceId,
          sourceCalendarName: `Google Calendar · ${accountEmail}`,
        });
        fullSync = true;
      }
      if ('invalidSyncToken' in result) throw new Error('Google Calendar needs a fresh sync. Try again.');

      const applied = await applyGoogleCalendarSync(sourceId, result.events, result.tombstones, fullSync);
      const now = new Date().toISOString();
      await saveGoogleCalendarConnection({
        accountEmail,
        sourceCalendarId: sourceId,
        syncToken: result.nextSyncToken,
        connectedAt: sameAccount ? currentConnection?.connectedAt ?? now : now,
        lastSyncedAt: now,
      });
      consecutiveFailures.current = 0;
      setStatus('connected');
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('karmyatra:sync-recovered'));
      return applied;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Google Calendar could not be synced.';
      setLastError(message);
      const needsReconnect = /access expired|declined|reconnect/i.test(message);
      setStatus(needsReconnect ? 'needs-reconnect' : 'error');
      consecutiveFailures.current += 1;
      if ((needsReconnect || consecutiveFailures.current >= 3) && typeof window !== 'undefined' && navigator.onLine) {
        window.dispatchEvent(new CustomEvent('karmyatra:sync-attention', { detail: { needsReconnect } }));
      }
      throw error;
    } finally {
      isSyncing.current = false;
    }
  }, [applyGoogleCalendarSync, googleCalendarConnection, removeGoogleCalendarConnection, saveGoogleCalendarConnection]);

  const connectAndSync = useCallback(async () => {
    const provider = new GoogleAuthProvider();
    provider.addScope(GOOGLE_CALENDAR_SCOPE);
    provider.setCustomParameters({ prompt: 'consent select_account' });
    let temporaryLocalSignIn = false;
    try {
      const currentUser = auth.currentUser;
      let credentialResult: Awaited<ReturnType<typeof signInWithPopup>>;
      if (!currentUser) {
        if (!isLocalWorkspace) throw new Error('Sign in to your Karmyatra account before connecting Google Calendar.');
        credentialResult = await signInWithPopup(auth, provider);
        temporaryLocalSignIn = true;
      } else if (currentUser.providerData.some((item) => item.providerId === 'google.com')) {
        credentialResult = await reauthenticateWithPopup(currentUser, provider);
      } else {
        credentialResult = await linkWithPopup(currentUser, provider);
      }
      const credential = GoogleAuthProvider.credentialFromResult(credentialResult);
      if (!credential?.accessToken) throw new Error('Google did not return Calendar access. Try connecting again.');
      const email = credentialResult.user.email || auth.currentUser?.email;
      if (!email) throw new Error('Google did not provide an account email. Try connecting again.');
      setAccessToken(credential.accessToken);
      const applied = await syncWithToken(credential.accessToken, email);
      toast.success(`Google Calendar connected${applied ? ` · ${applied.addedOrUpdated} event${applied.addedOrUpdated === 1 ? '' : 's'} synced` : ''}`);
      return true;
    } catch (error) {
      const code = (error as { code?: string })?.code;
      const message = code === 'auth/credential-already-in-use' || code === 'auth/account-exists-with-different-credential'
        ? 'That Google account is linked to a different Karmyatra account. Sign in to that account to connect its calendar.'
        : error instanceof Error ? error.message : 'Google Calendar could not be connected.';
      toast.error(message);
      return false;
    } finally {
      // The device-only workspace uses a temporary Firebase OAuth session only to obtain
      // the short-lived Google token. The token itself stays in memory and is never saved.
      if (temporaryLocalSignIn && auth.currentUser) {
        try { await signOut(auth); } catch { /* Keep the local workspace usable if cleanup fails. */ }
      }
    }
  }, [isLocalWorkspace, syncWithToken]);

  const syncNow = useCallback(async () => {
    if (!accessToken) return connectAndSync();
    try {
      const result = await syncWithToken(accessToken);
      if (result) toast.success(`${result.addedOrUpdated} Google Calendar event${result.addedOrUpdated === 1 ? '' : 's'} updated`);
      return true;
    } catch {
      return false;
    }
  }, [accessToken, connectAndSync, syncWithToken]);

  const disconnect = useCallback(async () => {
    setAccessToken(null);
    await removeGoogleCalendarConnection();
    setStatus('idle');
    setLastError('');
    toast.success('Google Calendar disconnected and its cached events removed');
  }, [removeGoogleCalendarConnection]);

  useEffect(() => {
    if (!accessToken || !googleCalendarConnection) return;
    const interval = window.setInterval(() => {
      void syncWithToken(accessToken).catch(() => {});
    }, AUTO_SYNC_INTERVAL_MS);
    const syncOnReturn = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void syncWithToken(accessToken).catch(() => {});
    };
    const syncOnReconnect = () => { void syncWithToken(accessToken).catch(() => {}); };
    document.addEventListener('visibilitychange', syncOnReturn);
    window.addEventListener('online', syncOnReconnect);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', syncOnReturn);
      window.removeEventListener('online', syncOnReconnect);
    };
  }, [accessToken, googleCalendarConnection, syncWithToken]);

  useEffect(() => {
    if (googleCalendarConnection && status === 'idle') setStatus(navigator.onLine ? 'needs-reconnect' : 'offline');
  }, [googleCalendarConnection, status]);

  return {
    connection: googleCalendarConnection,
    status,
    lastError,
    connectAndSync,
    syncNow,
    disconnect,
  };
}
