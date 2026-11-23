import * as React from 'react';
import { RotateCcw } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import { REMAPPABLE_SHORTCUTS, shortcutBinding } from '@/hooks/useKeyboardShortcuts';
import { splitBinding } from '@/utils/keyboardPolicy';
import {
  captureKeyCombo,
  findShortcutConflict,
  getDefaultShortcutBinding,
  isShortcutModified,
  resetSingleShortcutBinding,
} from '@/utils/shortcutCapture';

interface ShortcutRecorderDialogProps {
  recordingId: string | null;
  bindings: Record<string, string>;
  onSave: (id: string, value: string) => void;
  onClose: () => void;
  openerRef?: React.RefObject<HTMLElement>;
}

export function ShortcutRecorderDialog({
  recordingId,
  bindings,
  onSave,
  onClose,
  openerRef,
}: ShortcutRecorderDialogProps) {
  const [firstKey, setFirstKey] = React.useState('');
  const [error, setError] = React.useState('');

  const shortcut = React.useMemo(
    () => REMAPPABLE_SHORTCUTS.find(item => item.id === recordingId) ?? null,
    [recordingId],
  );
  const currentBinding = recordingId ? shortcutBinding(bindings, recordingId) : '';
  const defaultBinding = recordingId ? getDefaultShortcutBinding(recordingId) : '';
  const modified = recordingId ? isShortcutModified(recordingId, bindings) : false;
  const isSequence = Boolean(recordingId?.startsWith('nav:') && recordingId !== 'nav:list');

  React.useEffect(() => {
    setFirstKey('');
    setError('');
  }, [recordingId]);

  const handleClose = React.useCallback(() => {
    setFirstKey('');
    setError('');
    onClose();
  }, [onClose]);

  const handleCapture = (event: React.KeyboardEvent) => {
    if (!recordingId) return;
    if ((event.key === 'Enter' || event.code === 'Space') && event.target instanceof HTMLButtonElement) return;
    const combo = captureKeyCombo(event);
    if (!combo) return;

    event.preventDefault();
    event.stopPropagation();
    setError('');

    if (isSequence && !firstKey) {
      setFirstKey(combo);
      return;
    }

    const value = firstKey ? `${firstKey} then ${combo}` : combo;
    const conflict = findShortcutConflict(recordingId, value, bindings);
    if (conflict) {
      setError(`${value} is already used by “${conflict.label}”.`);
      setFirstKey('');
      return;
    }

    onSave(recordingId, value);
    handleClose();
  };

  const handleResetDefault = () => {
    if (!recordingId) return;
    const result = resetSingleShortcutBinding(recordingId, bindings);
    if (!result.ok) {
      setError(`Cannot restore ${result.defaultValue}: already used by “${result.conflict.label}”.`);
      return;
    }
    onSave(recordingId, result.value);
    handleClose();
  };

  return (
    <Dialog open={Boolean(recordingId)} onOpenChange={open => { if (!open) handleClose(); }}>
      <DialogContent
        data-keyboard-recorder
        className="sm:max-w-md"
        onKeyDownCapture={handleCapture}
        onEscapeKeyDown={event => {
          event.stopPropagation();
          if (firstKey) {
            event.preventDefault();
            setFirstKey('');
            setError('');
          }
        }}
        onOpenAutoFocus={event => {
          event.preventDefault();
          document.getElementById('keyboard-recording-target')?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          openerRef?.current?.focus({ preventScroll: true });
        }}
      >
        <DialogHeader>
          <DialogTitle>{shortcut?.label ?? 'Remap shortcut'}</DialogTitle>
          <DialogDescription>
            {isSequence
              ? 'Press two keys in sequence (for example G, then a letter). Escape cancels.'
              : 'Press the new key or key combination. Escape cancels.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Current binding</span>
            <span className="flex items-center gap-1">
              {currentBinding ? (
                splitBinding(currentBinding).map((part, idx) => (
                  <React.Fragment key={idx}>
                    {idx > 0 && <span className="text-[11px]">then</span>}
                    <Kbd>{part}</Kbd>
                  </React.Fragment>
                ))
              ) : (
                <span>Unassigned</span>
              )}
            </span>
          </div>

          <div
            id="keyboard-recording-target"
            tabIndex={0}
            className="rounded-xl border border-primary/40 bg-primary/5 px-4 py-4 text-center font-mono text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {firstKey ? (
              <span className="inline-flex items-center gap-2">
                <Kbd>{firstKey}</Kbd>
                <span className="text-muted-foreground">then …</span>
              </span>
            ) : (
              'Listening for keys…'
            )}
          </div>
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="text-sm text-destructive hover:underline whitespace-nowrap shrink-0"
              onClick={() => {
                if (recordingId) onSave(recordingId, '');
                handleClose();
              }}
            >
              Clear binding
            </button>
            {modified && defaultBinding && (
              <button
                type="button"
                className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline whitespace-nowrap shrink-0"
                onClick={handleResetDefault}
              >
                <RotateCcw aria-hidden="true" className="size-3.5" />
                Reset ({defaultBinding})
              </button>
            )}
          </div>
          <button
            type="button"
            className="text-sm text-muted-foreground hover:text-foreground hover:underline whitespace-nowrap shrink-0"
            onClick={handleClose}
          >
            Cancel
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
