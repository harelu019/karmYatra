import * as React from 'react';
import { toast } from '@/lib/toast';
import { useSettings } from '@/context/SettingsContext';
import type { LuminaSettings } from '@/types/settings';
import { useTasks } from '@/hooks/useTasks';
import { isActivelyRepeatingTask } from '@/utils/taskRecurrence';
import { countActiveLinkedChildren } from '@/utils/taskLists';
import { Button } from '@/components/ui/button';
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
  secondaryAction?: {
    label: string;
    run: () => Promise<void> | void;
  };
}

interface FocusedDeleteDetail extends FocusedDeleteTarget {
  opener: HTMLElement | null;
  animatedTaskId?: string;
}

export interface FocusedDeleteCommitDetail {
  taskId: string;
  childStrategy?: 'cascade' | 'orphan';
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
  const { allTasks, getTaskById, deleteTask } = useTasks();
  const [pending, setPending] = React.useState<FocusedDeleteDetail | null>(null);
  const [busy, setBusy] = React.useState(false);
  const handledAnimationRef = React.useRef(false);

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
      const linkedChildren = countActiveLinkedChildren(allTasks, [task.id]);
      if (linkedChildren > 0) {
        setPending({
          title: `Move “${task.title}” to Trash?`,
          description: `This task has ${linkedChildren} linked ${linkedChildren === 1 ? 'subtask' : 'subtasks'}. Delete those subtasks too or keep them as standalone tasks?`,
          confirm: 'Delete task & subtasks',
          opener: target,
          animatedTaskId: task.id,
          run: () => dispatchAnimatedOrFallback(target, task.id, 'cascade', () => deleteTask(task.id, { childStrategy: 'cascade' })),
          secondaryAction: {
            label: 'Delete task only',
            run: () => dispatchAnimatedOrFallback(target, task.id, 'orphan', () => deleteTask(task.id, { childStrategy: 'orphan' })),
          },
        });
        return;
      }
      setPending({
        title: `Move “${task.title}” to Trash?`,
        description: isActivelyRepeatingTask(task)
          ? 'This moves this occurrence to Trash. You can restore it later from Trash.'
          : 'This moves the task to Trash. You can restore it later from Trash.',
        confirm: 'Move to Trash',
        opener: target,
        animatedTaskId: task.id,
        run: () => dispatchAnimatedOrFallback(target, task.id, undefined, () => deleteTask(task.id)),
      });
    };

    const dispatchAnimatedOrFallback = async (
      opener: HTMLElement | null,
      taskId: string,
      childStrategy: 'cascade' | 'orphan' | undefined,
      fallback: () => Promise<void>,
    ) => {
      if (opener?.isConnected) {
        const commitEvent = new CustomEvent<FocusedDeleteCommitDetail>('karmyatra:focused-delete-commit', {
          bubbles: true,
          cancelable: true,
          detail: { taskId, childStrategy },
        });
        const unhandled = opener.dispatchEvent(commitEvent);
        if (!unhandled) {
          handledAnimationRef.current = true;
          return;
        }
      }
      await fallback();
    };

    window.addEventListener(FOCUSED_DELETE_EVENT, onRequest);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener(FOCUSED_DELETE_EVENT, onRequest);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [allTasks, deleteTask, getTaskById, settings]);

  const confirmDelete = async (action?: () => Promise<void> | void) => {
    if (!pending || busy) return;
    setBusy(true);
    try {
      await (action ?? pending.run)();
      setPending(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not delete this item.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog open={Boolean(pending)} onOpenChange={open => { if (!open && !busy) setPending(null); }}>
      <AlertDialogContent
        anchorElement={pending?.opener}
        onCloseAutoFocus={event => {
          if (handledAnimationRef.current) {
            event.preventDefault();
            handledAnimationRef.current = false;
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{pending?.title ?? 'Delete item?'}</AlertDialogTitle>
          <AlertDialogDescription>{pending?.description ?? ''}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-wrap gap-2">
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          {pending?.secondaryAction && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void confirmDelete(pending.secondaryAction?.run)}
            >
              {busy ? 'Updating…' : pending.secondaryAction.label}
            </Button>
          )}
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
