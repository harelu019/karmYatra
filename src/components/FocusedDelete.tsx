import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useSettings } from '@/context/SettingsContext';
import { useTasks } from '@/hooks/useTasks';
import { isTypingTarget, openKeyboardOverlay, shortcutBinding, shortcutMatches, shortcutPermitted } from '@/hooks/useKeyboardShortcuts';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';

const requestEvent = 'karmyatra:focused-delete';
type Request = { title: string; description: string; confirm: string; run: () => Promise<void> | void };

function matches(event: globalThis.KeyboardEvent, settings: ReturnType<typeof useSettings>['settings']) {
  const binding = shortcutBinding(settings.keyboardBindings, 'list:delete');
  return settings.enableShortcuts && !event.defaultPrevented && !event.repeat && !event.isComposing
    && !isTypingTarget(event.target) && !openKeyboardOverlay()
    && shortcutPermitted(binding, settings.enableCharacterShortcuts) && shortcutMatches(event, binding);
}

export function requestFocusedDelete(event: KeyboardEvent, settings: ReturnType<typeof useSettings>['settings'], request: Request) {
  if (event.target !== event.currentTarget || !matches(event.nativeEvent, settings)) return;
  event.preventDefault();
  event.stopPropagation();
  window.dispatchEvent(new CustomEvent(requestEvent, { detail: request }));
}

export function FocusedDelete() {
  const { settings } = useSettings();
  const { getTaskById, deleteTask } = useTasks();
  const [request, setRequest] = useState<Request | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    function open(next: Request) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setError('');
      setRequest(next);
    }
    function fromControl(event: Event) { open((event as CustomEvent<Request>).detail); }
    function fromTask(event: globalThis.KeyboardEvent) {
      if (!matches(event, settings) || !(event.target instanceof HTMLElement)) return;
      const id = event.target.dataset.focusedDeleteTask;
      const task = id && getTaskById(id);
      if (!task || task.deletedAt) return;
      event.preventDefault();
      open({ title: `Move “${task.title}” to Trash?`, description: 'You can restore it from the task list’s Trash.', confirm: 'Move to Trash', run: () => deleteTask(task.id) });
    }
    window.addEventListener(requestEvent, fromControl);
    window.addEventListener('keydown', fromTask);
    return () => {
      window.removeEventListener(requestEvent, fromControl);
      window.removeEventListener('keydown', fromTask);
    };
  }, [settings, getTaskById, deleteTask]);
  async function remove() {
    if (!request || busy.current) return;
    busy.current = true;
    setSaving(true);
    setError('');
    try { await request.run(); setRequest(null); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not delete this item. Try again.'); }
    finally { busy.current = false; setSaving(false); }
  }
  return <AlertDialog open={Boolean(request)} onOpenChange={open => { if (!open && !busy.current) setRequest(null); }}>
    <AlertDialogContent onOpenAutoFocus={event => { event.preventDefault(); confirm.current?.focus(); }}
      onCloseAutoFocus={event => {
        event.preventDefault();
        const target = opener.current?.isConnected ? opener.current : document.querySelector<HTMLElement>('[data-keyboard-primary]:not([inert] *)');
        target?.focus({ preventScroll: true });
      }}
      onKeyDown={event => { if (event.key === 'Enter' && event.repeat) event.preventDefault(); }}
      onEscapeKeyDown={event => { if (busy.current) event.preventDefault(); }}>
      <AlertDialogHeader><AlertDialogTitle>{request?.title}</AlertDialogTitle><AlertDialogDescription>{request?.description}</AlertDialogDescription></AlertDialogHeader>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <AlertDialogFooter><AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
        <Button ref={confirm} variant="destructive" disabled={saving} onClick={() => void remove()}>{saving ? 'Deleting…' : request?.confirm}</Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
