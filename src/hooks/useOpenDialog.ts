import { useSyncExternalStore } from 'react';

// Exclude closed, hidden, and inert dialogs; some routes retain their popup DOM after closing.
const OPEN_DIALOG_SELECTOR = '[role="dialog"]:not([data-state="closed"]):not([hidden]):not([inert]), [role="alertdialog"]:not([data-state="closed"]):not([hidden]):not([inert])';

function subscribe(onChange: () => void): () => void {
  // Dialog visibility changes through attributes or portal mount/unmount, so observe both.
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-state', 'hidden', 'inert', 'role'],
  });
  return () => observer.disconnect();
}

function readHasOpenDialog(): boolean {
  return document.querySelector(OPEN_DIALOG_SELECTOR) !== null;
}

/** Subscribe to whether any visible, interactive modal dialog is open. */
export function useHasOpenDialog(): boolean {
  return useSyncExternalStore(subscribe, readHasOpenDialog, () => false);
}
