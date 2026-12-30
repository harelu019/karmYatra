import * as React from 'react';
import { ResponsivePopup as Dialog } from '@/components/ui/ResponsivePopup';
import { useDesktopUpdater } from '@/context/DesktopUpdaterContext';
import { useSettings } from '@/context/SettingsContext';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import {
  computeDownloadPercent,
  formatReleaseDate,
  formatTransferBytes,
  parseReleaseNotesLines,
} from '@/utils/desktopUpdaterPolicy';
import { AlertCircle, ArrowDownToLine, ArrowRight, CheckCircle2, ExternalLink, RefreshCw, RotateCcw, X } from 'lucide-react';

export function DesktopUpdateModal() {
  const updater = useDesktopUpdater();
  const { settings } = useSettings();
  const reducedMotion = usePrefersReducedMotion() || settings.reduceMotion || settings.performanceMode;

  const {
    supported,
    phase,
    modalOpen,
    updateMeta,
    downloadedBytes,
    totalBytes,
    error,
    hasActiveFocusRun,
    hasActiveChill,
    closeUpdateModal,
    skipCurrentUpdate,
    installUpdate,
    checkForUpdates,
    relaunchNow,
    openReleasesPage,
  } = updater;

  const releaseDate = React.useMemo(() => formatReleaseDate(updateMeta?.date), [updateMeta?.date]);
  const noteBlocks = React.useMemo(() => parseReleaseNotesLines(updateMeta?.body), [updateMeta?.body]);
  const percent = React.useMemo(
    () => computeDownloadPercent(downloadedBytes, totalBytes),
    [downloadedBytes, totalBytes],
  );

  if (!supported) return null;

  const busyInstalling = phase === 'installing';
  const downloading = phase === 'downloading';
  const busy = downloading || busyInstalling || phase === 'checking';

  const title =
    phase === 'error'
      ? error?.title ?? 'Update could not finish'
      : phase === 'readyToRelaunch'
        ? 'Restart to finish updating'
        : busyInstalling
          ? 'Installing update'
          : downloading
            ? 'Downloading update'
            : phase === 'checking'
              ? 'Checking for updates'
              : 'A newer version is ready';

  return (
    <Dialog.Root
      open={modalOpen}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) closeUpdateModal();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[10025] bg-[var(--app-scrim-bg)]" />
        <Dialog.Content
          popupLayout="standard"
          onEscapeKeyDown={(event) => {
            if (busyInstalling) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (busyInstalling) event.preventDefault();
          }}
          className="z-[10026] max-w-[34rem] overflow-hidden app-popup-surface rounded-[24px] border border-border/80 text-foreground shadow-2xl"
        >
          <Dialog.Header className="flex items-start justify-between gap-3 border-b border-border/60 px-6 py-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                {phase === 'error' ? (
                  <AlertCircle className="h-5 w-5 text-destructive" />
                ) : phase === 'readyToRelaunch' ? (
                  <CheckCircle2 className="h-5 w-5" />
                ) : (
                  <ArrowDownToLine className="h-5 w-5" />
                )}
              </div>
              <div className="min-w-0">
                <Dialog.Title className="font-serif text-xl font-semibold tracking-tight text-foreground">
                  {title}
                </Dialog.Title>
                <Dialog.Description className="mt-0.5 text-xs text-muted-foreground">
                  Signed desktop release from GitHub Releases
                </Dialog.Description>
              </div>
            </div>
            {!busyInstalling && (
              <Dialog.Close
                aria-label="Close update dialog"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-4 w-4" />
              </Dialog.Close>
            )}
          </Dialog.Header>

          <Dialog.Body className="space-y-4 px-6 py-5">
            {updateMeta && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-3 text-xs">
                <div className="flex items-center gap-2 font-mono tabular-nums">
                  <span className="text-muted-foreground">v{updateMeta.currentVersion}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  <span className="font-semibold text-primary">v{updateMeta.version}</span>
                </div>
                {releaseDate && (
                  <span className="text-[11px] font-medium text-muted-foreground">{releaseDate}</span>
                )}
              </div>
            )}

            {phase === 'checking' && (
              <div className="flex items-center gap-3 py-4 text-xs text-muted-foreground">
                <RefreshCw className={`h-4 w-4 shrink-0 text-primary ${reducedMotion ? '' : 'animate-spin'}`} />
                <span>Checking GitHub Releases for signed desktop installers…</span>
              </div>
            )}

            {phase === 'error' && error && (
              <div className="space-y-2 border-l-2 border-destructive/60 pl-3.5 text-xs">
                <p className="leading-relaxed text-muted-foreground">{error.detail}</p>
              </div>
            )}

            {noteBlocks.length > 0 && phase !== 'checking' && (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  What changed
                </p>
                <div className="max-h-48 space-y-1.5 overflow-y-auto overscroll-contain border-y border-border/40 py-2.5 pr-1 text-xs leading-relaxed text-foreground/90">
                  {noteBlocks.map((block, index) => {
                    if (block.kind === 'heading') {
                      return (
                        <p key={index} className="pt-1 font-semibold text-foreground first:pt-0">
                          {block.text}
                        </p>
                      );
                    }
                    if (block.kind === 'bullet') {
                      return (
                        <div key={index} className="flex items-start gap-2 pl-0.5">
                          <span aria-hidden="true" className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-primary/70" />
                          <span>{block.text}</span>
                        </div>
                      );
                    }
                    return <p key={index}>{block.text}</p>;
                  })}
                </div>
              </div>
            )}

            {!noteBlocks.length && updateMeta && phase === 'available' && (
              <p className="text-xs leading-relaxed text-muted-foreground">
                A newer signed build of karmyatra. is published on GitHub. Installing will verify the package signature and restart the app while keeping your local workspace intact.
              </p>
            )}

            {(hasActiveFocusRun || hasActiveChill) && phase === 'available' && (
              <p className="border-l-2 border-primary/50 pl-3 text-xs leading-relaxed text-muted-foreground">
                {hasActiveFocusRun
                  ? 'Your running focus timer will pause safely and your workspace will save before restarting.'
                  : 'Your workspace and break timer state will save locally before restarting.'}
              </p>
            )}

            {(downloading || busyInstalling) && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">
                    {busyInstalling ? 'Verifying signature & launching installer…' : 'Downloading release package…'}
                  </span>
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-muted-foreground">
                    {totalBytes
                      ? `${formatTransferBytes(downloadedBytes)} / ${formatTransferBytes(totalBytes)}${percent !== null ? ` · ${percent}%` : ''}`
                      : downloadedBytes > 0
                        ? formatTransferBytes(downloadedBytes)
                        : 'Connecting…'}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Update download progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={busyInstalling ? 100 : percent ?? undefined}
                  className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
                >
                  <div
                    className={`h-full w-full origin-left rounded-full bg-primary ${
                      reducedMotion ? '' : 'transition-transform duration-200 ease-out'
                    } ${!totalBytes && downloading && !reducedMotion ? 'animate-pulse' : ''}`}
                    style={{
                      transform: `scaleX(${busyInstalling ? 1 : percent !== null ? percent / 100 : 0.35})`,
                    }}
                  />
                </div>
              </div>
            )}

            {phase === 'readyToRelaunch' && (
              <p className="text-xs leading-relaxed text-muted-foreground">
                Update installed cleanly. Restart karmyatra. to start using the new version.
              </p>
            )}
          </Dialog.Body>

          <Dialog.Footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-muted/20 px-6 py-3.5">
            <div className="flex items-center gap-3">
              {phase === 'available' && updateMeta && (
                <button
                  type="button"
                  onClick={skipCurrentUpdate}
                  className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                >
                  Skip v{updateMeta.version}
                </button>
              )}
              <button
                type="button"
                onClick={() => void openReleasesPage()}
                className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
              >
                <ExternalLink className="h-3 w-3" />
                <span>GitHub Releases</span>
              </button>
            </div>

            <div className="ml-auto flex items-center gap-2">
              {phase === 'error' ? (
                <>
                  <Dialog.Close className="min-h-9 rounded-xl border border-border px-3.5 py-1.5 text-xs font-semibold hover:bg-muted transition-colors">
                    Close
                  </Dialog.Close>
                  <button
                    type="button"
                    onClick={() =>
                      void (updateMeta ? installUpdate() : checkForUpdates({ manual: true, openIfAvailable: true }))
                    }
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{updateMeta ? 'Retry Install' : 'Retry Check'}</span>
                  </button>
                </>
              ) : phase === 'readyToRelaunch' ? (
                <>
                  <Dialog.Close className="min-h-9 rounded-xl border border-border px-3.5 py-1.5 text-xs font-semibold hover:bg-muted transition-colors">
                    Later
                  </Dialog.Close>
                  <button
                    type="button"
                    onClick={() => void relaunchNow()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Restart Now</span>
                  </button>
                </>
              ) : busy ? (
                <span className="text-xs font-medium text-muted-foreground">
                  {busyInstalling ? 'Installing update…' : downloading ? 'Downloading…' : 'Checking…'}
                </span>
              ) : (
                <>
                  <Dialog.Close className="min-h-9 rounded-xl border border-border px-3.5 py-1.5 text-xs font-semibold hover:bg-muted transition-colors">
                    Later
                  </Dialog.Close>
                  <button
                    type="button"
                    disabled={!updateMeta}
                    onClick={() => void installUpdate()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5" />
                    <span>Install &amp; Restart</span>
                  </button>
                </>
              )}
            </div>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
