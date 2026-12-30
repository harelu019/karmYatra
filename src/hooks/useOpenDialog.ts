import { useSyncExternalStore } from 'react';

// Exclude closed, hidden, and inert dialogs; some routes retain their popup DOM after closing.
const OPEN_DIALOG_SELECTOR = '[role="dialog"]:not([data-state="closed"]):not([hidden]):not([inert]), [role="alertdialog"]:not([data-state="closed"]):not([hidden]):not([inert])';

let registeredOpenCount = 0;
let fallbackHasDialog = false;
const listeners = new Set<() => void>();
let bodyObserver: MutationObserver | null = null;

function notify() {
  for (const listener of listeners) listener();
}

function refreshFallback() {
  const next = typeof document !== 'undefined' && document.querySelector(OPEN_DIALOG_SELECTOR) !== null;
  if (next !== fallbackHasDialog) {
    fallbackHasDialog = next;
    if (registeredOpenCount === 0) notify();
  }
}

function ensureObserver() {
  if (bodyObserver || typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
  // Observe body subtrees and dialog visibility attributes so retained closed portals
  // cannot leave fallbackHasDialog stuck true.
  bodyObserver = new MutationObserver(() => {
    if (registeredOpenCount === 0) refreshFallback();
  });
  bodyObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-state', 'hidden', 'inert', 'role'],
  });
  fallbackHasDialog = document.querySelector(OPEN_DIALOG_SELECTOR) !== null;
}

function teardownObserverIfIdle() {
  if (listeners.size === 0 && bodyObserver) {
    bodyObserver.disconnect();
    bodyObserver = null;
    fallbackHasDialog = false;
  }
}

/** Register a mounted interactive dialog so Reminder stacking skips DOM polling. */
export function registerOpenDialog(): () => void {
  const wasZero = registeredOpenCount === 0;
  registeredOpenCount += 1;
  if (wasZero) notify();
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    registeredOpenCount = Math.max(0, registeredOpenCount - 1);
    if (registeredOpenCount === 0) {
      refreshFallback();
      notify();
    }
  };
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  ensureObserver();
  return () => {
    listeners.delete(onChange);
    teardownObserverIfIdle();
  };
}

function readHasOpenDialog(): boolean {
  return registeredOpenCount > 0 || fallbackHasDialog;
}

/** Subscribe to open-dialog transitions (used by React and DOM integration tests). */
export function subscribeOpenDialog(onChange: () => void): () => void {
  return subscribe(onChange);
}

/** Read current open-dialog snapshot synchronously. */
export function hasOpenDialogSnapshot(): boolean {
  return readHasOpenDialog();
}

/** Subscribe to whether any visible, interactive modal dialog is open. */
export function useHasOpenDialog(): boolean {
  return useSyncExternalStore(subscribe, readHasOpenDialog, () => false);
}

