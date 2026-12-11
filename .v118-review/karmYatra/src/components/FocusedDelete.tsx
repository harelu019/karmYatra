import * as React from 'react';
import { toast } from '@/lib/toast';
import { useSettings } from '@/context/SettingsContext';
import type { LuminaSettings } from '@/types/settings';
import { useTasks } from '@/hooks/useTasks';
import {
  isTypingTarget,
  openKeyboardOverlay,
  shortcutBinding,
  shortcutMatches,
  shortcutPermitted,
} from '@/hooks/useKeyboardShortcuts';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

export interface FocusedDeleteTarget {
  title: string;
  description: string;
  confirm: string;
  run: () => Promise<void> | void;
}

interface FocusedDeleteDetail extends FocusedDeleteTarget {
  opener: HTMLElement | null;
}

const FOCUSED_DELETE_EVENT = 'karmyatra:focused-delete';

function matchesDeleteShortcut(
  event: KeyboardEvent,
  target: EventTarget | null,
  settings: Pick<LuminaSettings, 'enableShortcuts' | 'enableCharacterShortcuts' | 'keyboardBindings'>,
): boolean {
  if (!settings.enableShortcuts || event.defaultPrevented || event.isComposing || event.repeat) return false;
  if (openKeyboardOverlay() || isTypingTarget(target)) return false;
  const binding = shortcutBinding(settings.keyboardBindings, 'list:delete');
  return shortcutPermitted(binding, settings.enableCharacterShortcuts) && shortcutMatches(event, binding);
}

export function requestFocusedDelete(
  event: React.KeyboardEvent,
  settings: Pick<LuminaSettings, 'enableShortcuts' | 'enableCharacterShortcuts' | 'keyboardBindings'>,
  target: FocusedDeleteTarget,
): boolean {
  if (!matchesDeleteShortcut(event.nativeEvent, event.target, settings)) return false;
  event.preventDefault();
  event.stopPropagation();
  const opener =
    event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
  window.dispatchEvent(new CustomEvent<FocusedDeleteDetail>(FOCUSED_DELETE_EVENT, {
    detail: { ...target, opener },
  }));
  return true;
}

export function FocusedDelete() {
  const { settings } = useSettings();
  const { getTaskById, deleteTask } = useTasks();
  const [pending, setPending] = React.useState<FocusedDeleteDetail | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    const onRequest = (event: Event) => {
      const detail = (event as CustomEvent<FocusedDeleteDetail>).detail;
      if (!detail) return;
      setPending(detail);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (!matchesDeleteShortcut(event, event.target, settings)) return;
      const target = event.target instanceof HTMLElement
        ? event.target.closest<HTMLElement>('[data-focused-delete-task]')
        : null;
      const taskId = target?.getAttribute('data-focused-delete-task');
      if (!taskId) return;
      const task = getTaskById(taskId);
      if (!task || task.deletedAt) return;
      event.preventDefault();
      event.stopPropagation();
      setPending({
        title: `Move “${task.title}” to Trash?`,
        description: task.recurrence || task.recurrenceSeriesId
          ? 'This moves this occurrence to Trash. You can restore it later from Trash.'
          : 'This moves the task to Trash. You can restore it later from Trash.',
        confirm: 'Move to Trash',
        opener: target,
        run: () => deleteTask(task.id),
      });
    };

    window.addEventListener(FOCUSED_DELETE_EVENT, onRequest);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener(FOCUSED_DELETE_EVENT, onRequest);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [deleteTask, getTaskById, settings]);

  const confirmDelete = async () => {
    if (!pending || busy) return;
    setBusy(true);
    try {
      await pending.run();
      setPending(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not delete this item.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog open={Boolean(pending)} onOpenChange={open => { if (!open && !busy) setPending(null); }}>
      <AlertDialogContent anchorElement={pending?.opener}>
        <AlertDialogHeader>
          <AlertDialogTitle>{pending?.title ?? 'Delete item?'}</AlertDialogTitle>
          <AlertDialogDescription>{pending?.description ?? ''}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={event => {
              event.preventDefault();
              void confirmDelete();
            }}
          >
            {busy ? 'Deleting…' : pending?.confirm ?? 'Delete'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
