import * as React from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import { ResponsivePopup as Dialog } from '@/components/ui/ResponsivePopup';
import {
  ERASE_CONFIRMATION_WORD,
  eraseAllLocalAppData,
  isEraseConfirmationValid,
} from '@/lib/resetLocalAppData';
import { isDesktopApp } from '@/lib/platform/runtime';

interface EraseAllDataModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeUid: string | null;
  isLocalWorkspace: boolean;
  signOut: () => Promise<void>;
}

export default function EraseAllDataModal({
  open,
  onOpenChange,
  activeUid,
  isLocalWorkspace,
  signOut,
}: EraseAllDataModalProps) {
  const [confirmation, setConfirmation] = React.useState('');
  const [erasing, setErasing] = React.useState(false);

  React.useEffect(() => {
    if (!open) {
      setConfirmation('');
      setErasing(false);
    }
  }, [open]);

  const canConfirm = isEraseConfirmationValid(confirmation) && !erasing;
  const desktop = isDesktopApp();

  const handleErase = async () => {
    if (!canConfirm) return;
    setErasing(true);
    await eraseAllLocalAppData({
      activeUid,
      signOut: !isLocalWorkspace ? signOut : undefined,
    });
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!erasing) onOpenChange(nextOpen);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[10025] bg-[var(--app-scrim-bg)]" />
        <Dialog.Content
          popupLayout="standard"
          onEscapeKeyDown={(event) => {
            if (erasing) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (erasing) event.preventDefault();
          }}
          className="z-[10026] max-w-[32rem] overflow-hidden app-popup-surface rounded-[24px] border border-rose-500/40 text-foreground shadow-2xl"
        >
          <Dialog.Header className="flex items-start justify-between gap-3 border-b border-border/60 px-6 py-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <Dialog.Title className="font-serif text-xl font-semibold tracking-tight text-foreground">
                  Erase all data on this device?
                </Dialog.Title>
                <Dialog.Description className="mt-0.5 text-xs text-muted-foreground">
                  Restarts karmyatra. as a brand-new first visit.
                </Dialog.Description>
              </div>
            </div>
            {!erasing && (
              <Dialog.Close
                aria-label="Close erase data dialog"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-4 w-4" />
              </Dialog.Close>
            )}
          </Dialog.Header>

          <Dialog.Body className="space-y-4 px-6 py-5 text-xs leading-relaxed">
            <p className="text-muted-foreground">
              This permanently removes all locally stored tasks, focus logs, habits, goals,
              reflections, drafts, saved settings, caches
              {desktop ? ', desktop snapshots, and pending native alarms' : ''} on this device.
            </p>

            {!isLocalWorkspace && (
              <p className="border-l-2 border-primary/50 pl-3 text-muted-foreground">
                You will be signed out on this device, but your synced cloud account is{' '}
                <strong className="font-semibold text-foreground">not deleted</strong>. Signing
                back in later will restore your cloud data.
              </p>
            )}

            <div className="space-y-1.5 pt-1">
              <label
                htmlFor="erase-all-data-confirmation"
                className="block font-semibold text-foreground"
              >
                Type <span className="font-mono text-rose-600 dark:text-rose-400">{ERASE_CONFIRMATION_WORD}</span> to confirm
              </label>
              <input
                id="erase-all-data-confirmation"
                type="text"
                autoComplete="off"
                spellCheck={false}
                disabled={erasing}
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && canConfirm) {
                    event.preventDefault();
                    void handleErase();
                  }
                }}
                placeholder={ERASE_CONFIRMATION_WORD}
                className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 font-mono text-xs uppercase tracking-wider text-foreground placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/60"
              />
            </div>
          </Dialog.Body>

          <Dialog.Footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border/60 bg-muted/20 px-6 py-3.5">
            <Dialog.Close
              disabled={erasing}
              className="min-h-9 rounded-xl border border-border px-4 py-1.5 text-xs font-semibold hover:bg-muted transition-colors disabled:opacity-40"
            >
              Cancel
            </Dialog.Close>
            <button
              type="button"
              disabled={!canConfirm}
              onClick={() => void handleErase()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{erasing ? 'Erasing…' : 'Erase & Restart'}</span>
            </button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
