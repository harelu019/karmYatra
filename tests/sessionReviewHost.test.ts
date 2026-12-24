import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('session review hosts release settled mounts and retain focus write reporting', () => {
  const workspace = readFileSync('src/WorkspaceApp.tsx', 'utf8');
  const focusReview = readFileSync('src/components/focus/FocusSessionReview.tsx', 'utf8');
  const chillStore = readFileSync('src/hooks/useChillSessions.tsx', 'utf8');

  assert.match(workspace, /const focusMounted = hasFocusReview \|\| focusWritePending/);
  assert.match(workspace, /const chillMounted = hasChillReview/);
  assert.match(workspace, /onPendingWriteChange=\{setFocusWritePending\}/);
  assert.match(focusReview, /onPendingWriteChange\?\.\(true\)/);
  assert.match(focusReview, /if \(!sessionSync\) onPendingWriteChange\?\.\(false\)/);

  // Break writes now go through the shared dataStore/accountSync outbox while draining legacy pending keys.
  assert.match(chillStore, /setDoc\(doc\(db, 'users', uid, 'chillSessions', record\.id\), record\)/);
  assert.match(chillStore, /drainLegacyPending\(\)/);
});
