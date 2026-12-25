import * as React from 'react';
import { invoke } from '@tauri-apps/api/core';
import type { Update } from '@tauri-apps/plugin-updater';
import { isDesktopApp } from '@/lib/platform/runtime';
import { getTauriOpenerBridge } from '@/lib/platform/tauriGlobals';
import { saveDesktopWorkspaceSnapshot } from '@/lib/platform/desktopSnapshots';
import { deviceStateStorage, flushDeviceState } from '@/lib/storage/deviceState';
import { useAuth } from '@/context/AuthContext';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { toast } from '@/lib/toast';
import {
  classifyUpdaterError,
  GITHUB_RELEASES_URL,
  readLastUpdateCheckAt,
  readSkippedUpdateVersion,
  shouldPromptUpdateModal,
  writeLastUpdateCheckAt,
  writeSkippedUpdateVersion,
  type ClassifiedUpdaterError,
} from '@/utils/desktopUpdaterPolicy';

export type DesktopUpdatePhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'installing'
  | 'readyToRelaunch'
  | 'upToDate'
  | 'error';

export interface DesktopUpdateMetadata {
  currentVersion: string;
  version: string;
  date?: string;
  body?: string;
}

export interface DesktopUpdaterContextValue {
  supported: boolean;
  updaterConfigured: boolean | null;
  phase: DesktopUpdatePhase;
  modalOpen: boolean;
  updateMeta: DesktopUpdateMetadata | null;
  downloadedBytes: number;
  totalBytes: number | null;
  lastCheckedAt: number | null;
  error: ClassifiedUpdaterError | null;
  hasActiveFocusRun: boolean;
  hasActiveChill: boolean;
  checkForUpdates: (options?: { manual?: boolean; openIfAvailable?: boolean }) => Promise<void>;
  openUpdateModal: () => void;
  closeUpdateModal: () => void;
  skipCurrentUpdate: () => void;
  installUpdate: () => Promise<void>;
  relaunchNow: () => Promise<void>;
  openReleasesPage: () => Promise<void>;
}

const DEFAULT_VALUE: DesktopUpdaterContextValue = {
  supported: false,
  updaterConfigured: null,
  phase: 'idle',
  modalOpen: false,
  updateMeta: null,
  downloadedBytes: 0,
  totalBytes: null,
  lastCheckedAt: null,
  error: null,
  hasActiveFocusRun: false,
  hasActiveChill: false,
  checkForUpdates: async () => {},
  openUpdateModal: () => {},
  closeUpdateModal: () => {},
  skipCurrentUpdate: () => {},
  installUpdate: async () => {},
  relaunchNow: async () => {},
  openReleasesPage: async () => {},
};

const DesktopUpdaterContext = React.createContext<DesktopUpdaterContextValue>(DEFAULT_VALUE);

export function useDesktopUpdater(): DesktopUpdaterContextValue {
  return React.useContext(DesktopUpdaterContext);
}

interface DiagnosticsUpdaterSlice {
  updaterConfigured?: boolean;
}

export function DesktopUpdaterProvider({ children }: { children: React.ReactNode }) {
  const desktop = isDesktopApp();
  const { user } = useAuth();
  const timer = useFocusTimer();
  const uid = user?.uid ?? '';

  const [updaterConfigured, setUpdaterConfigured] = React.useState<boolean | null>(null);
  const [phase, setPhase] = React.useState<DesktopUpdatePhase>('idle');
  const [modalOpen, setModalOpen] = React.useState(false);
  const [updateMeta, setUpdateMeta] = React.useState<DesktopUpdateMetadata | null>(null);
  const [downloadedBytes, setDownloadedBytes] = React.useState(0);
  const [totalBytes, setTotalBytes] = React.useState<number | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = React.useState<number | null>(() =>
    desktop ? readLastUpdateCheckAt(deviceStateStorage) : null,
  );
  const [error, setError] = React.useState<ClassifiedUpdaterError | null>(null);

  const activeUpdateRef = React.useRef<Update | null>(null);
  const checkInFlightRef = React.useRef(false);
  const installInFlightRef = React.useRef(false);
  const startupCheckedRef = React.useRef(false);
  const mountedRef = React.useRef(true);
  const timerRef = React.useRef(timer);
  timerRef.current = timer;
  const uidRef = React.useRef(uid);
  uidRef.current = uid;

  const releaseActiveUpdate = React.useCallback(async () => {
    const existing = activeUpdateRef.current;
    activeUpdateRef.current = null;
    if (existing) {
      await existing.close().catch(() => {});
    }
  }, []);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      void releaseActiveUpdate();
    };
  }, [releaseActiveUpdate]);

  const checkForUpdates = React.useCallback(
    async ({ manual = false, openIfAvailable = true }: { manual?: boolean; openIfAvailable?: boolean } = {}) => {
      if (!desktop || checkInFlightRef.current || installInFlightRef.current) return;
      checkInFlightRef.current = true;

      let configured = updaterConfigured;
      if (configured === null) {
        try {
          const diagnostics = await invoke<DiagnosticsUpdaterSlice>('get_desktop_diagnostics');
          configured = diagnostics.updaterConfigured !== false;
        } catch {
          configured = true;
        }
        if (mountedRef.current) setUpdaterConfigured(configured);
      }

      if (!configured) {
        checkInFlightRef.current = false;
        if (manual && mountedRef.current) {
          const unconfiguredError = classifyUpdaterError(new Error('Updater is not configured'), {
            updaterConfigured: false,
          });
          setError(unconfiguredError);
          setPhase('error');
          setModalOpen(true);
        }
        return;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        checkInFlightRef.current = false;
        if (manual && mountedRef.current) {
          const offlineError = classifyUpdaterError(new Error('Offline'), { online: false });
          setError(offlineError);
          setPhase('error');
          setModalOpen(true);
        }
        return;
      }

      if (mountedRef.current) {
        setError(null);
        setPhase('checking');
      }

      try {
        const { check } = await import('@tauri-apps/plugin-updater');
        const nextUpdate = await check({ timeout: 20_000 });
        if (!mountedRef.current) {
          await nextUpdate?.close().catch(() => {});
          return;
        }

        const checkedAt = Date.now();
        writeLastUpdateCheckAt(deviceStateStorage, checkedAt);
        setLastCheckedAt(checkedAt);

        if (!nextUpdate) {
          await releaseActiveUpdate();
          setUpdateMeta(null);
          setDownloadedBytes(0);
          setTotalBytes(null);
          setPhase('upToDate');
          if (manual) {
            toast.success(`karmyatra. is up to date (v${__APP_VERSION__}).`);
          }
          return;
        }

        await releaseActiveUpdate();
        activeUpdateRef.current = nextUpdate;
        const meta: DesktopUpdateMetadata = {
          currentVersion: nextUpdate.currentVersion || __APP_VERSION__,
          version: nextUpdate.version,
          date: nextUpdate.date,
          body: nextUpdate.body,
        };
        setUpdateMeta(meta);
        setDownloadedBytes(0);
        setTotalBytes(null);
        setPhase('available');

        const skipped = readSkippedUpdateVersion(deviceStateStorage);
        const shouldOpen = openIfAvailable && shouldPromptUpdateModal(meta.version, meta.currentVersion, skipped, manual);
        if (shouldOpen) {
          const immersionOpen = Boolean(document.querySelector('[data-break-immersive-overlay][data-state="open"]'));
          if (!manual && immersionOpen) {
            toast.info(`karmyatra. v${meta.version} is available in Settings → Account & Data.`);
          } else {
            setModalOpen(true);
          }
        }
      } catch (err) {
        if (!mountedRef.current) return;
        const classified = classifyUpdaterError(err, {
          updaterConfigured: configured ?? undefined,
          online: typeof navigator === 'undefined' ? true : navigator.onLine,
        });
        if (manual) {
          setError(classified);
          setPhase('error');
          setModalOpen(true);
        } else {
          // Silent background checks should never interrupt offline or unconfigured sessions.
          setPhase('idle');
        }
      } finally {
        checkInFlightRef.current = false;
      }
    },
    [desktop, releaseActiveUpdate, updaterConfigured],
  );

  // Check once on desktop startup after the workspace settles.
  React.useEffect(() => {
    if (!desktop || startupCheckedRef.current) return;
    startupCheckedRef.current = true;
    const handle = window.setTimeout(() => {
      void checkForUpdates({ manual: false, openIfAvailable: true });
    }, 8_000);
    return () => window.clearTimeout(handle);
  }, [checkForUpdates, desktop]);

  const flushWorkspaceBeforeRestart = React.useCallback(async () => {
    const currentTimer = timerRef.current;
    if (currentTimer.activeSession?.status === 'running') {
      currentTimer.pauseTimer();
    }
    const activeUid = uidRef.current;
    if (activeUid) {
      await flushDeviceState(`lumina:focusActiveSession:${activeUid}`).catch(() => {});
      await saveDesktopWorkspaceSnapshot(activeUid).catch(() => false);
    }
  }, []);

  const installUpdate = React.useCallback(async () => {
    if (!desktop || installInFlightRef.current) return;
    let update = activeUpdateRef.current;
    if (!update) {
      await checkForUpdates({ manual: true, openIfAvailable: true });
      update = activeUpdateRef.current;
      if (!update) return;
    }

    installInFlightRef.current = true;
    setError(null);
    setDownloadedBytes(0);
    setTotalBytes(null);
    setPhase('downloading');

    try {
      let downloaded = 0;
      await update.download((event) => {
        if (!mountedRef.current) return;
        if (event.event === 'Started') {
          downloaded = 0;
          setDownloadedBytes(0);
          setTotalBytes(typeof event.data.contentLength === 'number' && event.data.contentLength > 0 ? event.data.contentLength : null);
        } else if (event.event === 'Progress') {
          downloaded += event.data.chunkLength;
          setDownloadedBytes(downloaded);
        }
      });

      if (!mountedRef.current) return;
      setPhase('installing');
      await flushWorkspaceBeforeRestart();
      await update.install();
      activeUpdateRef.current = null;

      // Windows exits automatically when launching the passive NSIS installer;
      // macOS and Linux return here and require explicit relaunch.
      if (mountedRef.current) {
        setPhase('readyToRelaunch');
      }
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    } catch (err) {
      if (!mountedRef.current) return;
      setError(
        classifyUpdaterError(err, {
          updaterConfigured: updaterConfigured ?? undefined,
          online: typeof navigator === 'undefined' ? true : navigator.onLine,
        }),
      );
      setPhase('error');
    } finally {
      installInFlightRef.current = false;
    }
  }, [checkForUpdates, desktop, flushWorkspaceBeforeRestart, updaterConfigured]);

  const relaunchNow = React.useCallback(async () => {
    if (!desktop) return;
    await flushWorkspaceBeforeRestart();
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
  }, [desktop, flushWorkspaceBeforeRestart]);

  const skipCurrentUpdate = React.useCallback(() => {
    if (updateMeta?.version) {
      writeSkippedUpdateVersion(deviceStateStorage, updateMeta.version);
      toast.info(`Skipped prompt for v${updateMeta.version}. You can still update anytime from Settings.`);
    }
    setModalOpen(false);
  }, [updateMeta?.version]);

  const openReleasesPage = React.useCallback(async () => {
    try {
      const opener = getTauriOpenerBridge();
      if (opener?.openUrl) {
        await opener.openUrl(GITHUB_RELEASES_URL);
        return;
      }
    } catch {
      // Fall through to link/clipboard fallback.
    }
    try {
      await navigator.clipboard?.writeText(GITHUB_RELEASES_URL);
      toast.info('Copied GitHub Releases link to clipboard.');
    } catch {
      toast.info(`Open ${GITHUB_RELEASES_URL}`);
    }
  }, []);

  const openUpdateModal = React.useCallback(() => {
    if (!desktop) return;
    setModalOpen(true);
    if (!updateMeta && !checkInFlightRef.current && phase !== 'error') {
      void checkForUpdates({ manual: true, openIfAvailable: true });
    }
  }, [checkForUpdates, desktop, phase, updateMeta]);

  const closeUpdateModal = React.useCallback(() => {
    if (phase === 'installing') return;
    setModalOpen(false);
  }, [phase]);

  const value = React.useMemo<DesktopUpdaterContextValue>(
    () => ({
      supported: desktop,
      updaterConfigured,
      phase,
      modalOpen,
      updateMeta,
      downloadedBytes,
      totalBytes,
      lastCheckedAt,
      error,
      hasActiveFocusRun: timer.activeSession?.status === 'running',
      hasActiveChill: Boolean(timer.chill),
      checkForUpdates,
      openUpdateModal,
      closeUpdateModal,
      skipCurrentUpdate,
      installUpdate,
      relaunchNow,
      openReleasesPage,
    }),
    [
      checkForUpdates,
      closeUpdateModal,
      desktop,
      downloadedBytes,
      error,
      installUpdate,
      lastCheckedAt,
      modalOpen,
      openReleasesPage,
      openUpdateModal,
      phase,
      relaunchNow,
      skipCurrentUpdate,
      timer.activeSession?.status,
      timer.chill,
      totalBytes,
      updateMeta,
      updaterConfigured,
    ],
  );

  return <DesktopUpdaterContext.Provider value={value}>{children}</DesktopUpdaterContext.Provider>;
}
